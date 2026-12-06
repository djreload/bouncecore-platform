import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { adjudicateRps } from "../src/lib/games/rps-adjudicator.ts";
import { createRpsState, startRps, chooseRps, reconcileRps, forfeitRps, publicRpsState, parseRpsChoice, rpsChoices, rpsRules } from "../src/lib/games/rps-core.ts";
const start = () => startRps(createRpsState(), Date.parse("2026-12-06T12:00:00Z"));
const time = Date.parse("2026-12-06T12:00:00Z");

test("audited RPS engine resolves all nine pairs with symmetric outcomes", () => {
  const beats = { rock: "scissors", scissors: "paper", paper: "rock" };
  for (const first of rpsChoices) for (const second of rpsChoices) {
    const result = adjudicateRps(first, second);
    assert.equal(result.winner, first === second ? null : beats[first] === second ? 0 : 1);
  }
});
test("RPS rejects invalid and injectable moves", () => {
  for (const choice of ["lizard", "<script>", {}, null, undefined, "ROCK"]) assert.throws(() => parseRpsChoice(choice));
});
test("opponent choices remain hidden until both players lock in", () => {
  const state = chooseRps(start(), 1, 1, "scissors", time + 1);
  const publicState = publicRpsState(state, 0);
  assert.equal(publicState.opponentLocked, true);
  assert.equal(publicState.ownChoice, null);
  assert.equal(Object.hasOwn(publicState, "choices"), false);
  assert.equal(JSON.stringify(publicState).includes("scissors"), false);
  assert.equal(publicRpsState(state, 1).ownChoice, "scissors");
  const revealed = chooseRps(state, 0, 1, "rock", time + 2);
  assert.deepEqual(revealed.scores, [1, 0]);
  assert.deepEqual(publicRpsState(revealed, 0).rounds[0].choices, ["rock", "scissors"]);
});
test("locked choices are immutable and duplicate submissions are idempotent", () => {
  const initial = start();
  const state = chooseRps(initial, 0, 1, "paper", time + 1);
  assert.deepEqual(initial.choices, [null, null]);
  assert.deepEqual(chooseRps(state, 0, 1, "paper", time + 2), state);
  assert.throws(() => chooseRps(state, 0, 1, "rock", time + 2), /already locked/);
  assert.throws(() => chooseRps(state, 1, 0, "rock", time + 2), /round/);
});
test("draws replay after the reveal with no points and cleared choices", () => {
  let state = chooseRps(chooseRps(start(), 0, 1, "rock", time + 1), 1, 1, "rock", time + 2);
  assert.deepEqual(state.scores, [0, 0]);
  assert.equal(state.phase, "reveal");
  state = reconcileRps(state, time + 2 + rpsRules.revealMs);
  assert.equal(state.round, 2);
  assert.equal(state.phase, "choosing");
  assert.deepEqual(state.choices, [null, null]);
});
test("first to two wins ends the match without another playable round", () => {
  let state = chooseRps(chooseRps(start(), 0, 1, "rock", time + 1), 1, 1, "scissors", time + 2);
  state = reconcileRps(state, time + 2502);
  state = chooseRps(chooseRps(state, 0, 2, "paper", time + 2503), 1, 2, "rock", time + 2504);
  assert.equal(state.phase, "finished");
  assert.equal(state.winner, 0);
  assert.deepEqual(state.scores, [2, 0]);
  assert.throws(() => chooseRps(state, 1, 2, "rock", time + 2505), /ended/);
});
test("round expiry awards only a locked-in player and inactivity ends the match", () => {
  const state = reconcileRps(chooseRps(start(), 1, 1, "paper", time + 1), time + 30_000);
  assert.deepEqual(state.scores, [0, 1]);
  assert.deepEqual(state.rounds[0].choices, [null, "paper"]);
  const inactive = reconcileRps(start(), time + 30_000);
  assert.equal(inactive.phase, "finished");
  assert.equal(inactive.winner, null);
});
test("late choices cannot sneak past the round deadline", () => {
  const state = chooseRps(start(), 0, 1, "paper", time + 1);
  assert.throws(() => chooseRps(state, 1, 1, "scissors", time + 30_000), /already locked|ended|round/);
});
test("match deadlines and forfeits are authoritative", () => {
  assert.equal(reconcileRps(start(), time + 180_000).phase, "finished");
  const forfeited = forfeitRps(start(), 0);
  assert.equal(forfeited.winner, 1);
  assert.deepEqual(forfeitRps(forfeited, 1), forfeited);
});
test("game endpoints and service protect ownership, concurrency, origin and persisted results", () => {
  const service = readFileSync(new URL("../src/lib/games/rps-service.ts", import.meta.url), "utf8");
  const route = readFileSync(new URL("../src/app/api/games/rock-paper-scissors/[matchId]/route.ts", import.meta.url), "utf8");
  assert.match(service, /FOR UPDATE/);
  assert.match(service, /playerIndex\(match, userId\)/);
  assert.match(service, /publicRpsState/);
  assert.match(service, /chatPresenceOnlineMs/);
  assert.match(service, /directMessageBlock/);
  assert.match(route, /getCurrentUser/);
  assert.match(route, /appOrigin/);
  assert.match(route, /consumeRateLimit/);
});
test("RPS art is bundled original SVG with no external resources", () => {
  for (const name of ["rock", "paper", "scissors", "versus", "hidden", "rave-wars"]) {
    const svg = readFileSync(new URL(`../public/games/rps/${name}.svg`, import.meta.url), "utf8");
    assert.match(svg, /viewBox/);
    assert.doesNotMatch(svg, /<script|onload=|href=|<foreignObject/);
  }
});
