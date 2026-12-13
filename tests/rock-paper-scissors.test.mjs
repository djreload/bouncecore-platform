import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { adjudicateRps } from "../src/lib/games/rps-adjudicator.ts";
import { createRpsState, startRps, chooseRps, reconcileRps, forfeitRps, publicRpsState, parseRpsChoice, rpsChoices, rpsCountdownStep, rpsRules } from "../src/lib/games/rps-core.ts";
const start = () => startRps(createRpsState(), Date.parse("2026-12-06T12:00:00Z"));
const time = Date.parse("2026-12-06T12:00:00Z");
const reveal = (state) => reconcileRps(state, Date.parse(state.countdownEndsAt));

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

test("RPS reveals at 1.25 seconds with three equal countdown beats", () => {
  assert.equal(rpsRules.countdownMs, 1250);
  assert.equal(rpsRules.revealMs, 2500);
  const state = chooseRps(chooseRps(start(), 0, 1, "rock", time + 1), 1, 1, "scissors", time + 2);
  const end = Date.parse(state.countdownEndsAt);
  assert.equal(end - (time + 2), 1250);
  for (const [elapsed, step] of [[0, 3], [416, 3], [417, 2], [833, 2], [834, 1], [1249, 1], [1250, 0], [2000, 0]]) {
    assert.equal(rpsCountdownStep(state.countdownEndsAt, time + 2 + elapsed), step);
  }
  assert.equal(rpsCountdownStep(null, time), 0);
  assert.equal(rpsCountdownStep("invalid", time), 0);
  assert.equal(reconcileRps(state, end - 1).phase, "countdown");
  assert.deepEqual(reconcileRps(state, end).rounds[0].choices, ["rock", "scissors"]);
});
test("opponent choices and scores remain hidden throughout the reveal countdown", () => {
  const state = chooseRps(start(), 1, 1, "scissors", time + 1);
  const publicState = publicRpsState(state, 0);
  assert.equal(publicState.opponentLocked, true);
  assert.equal(publicState.ownChoice, null);
  assert.equal(Object.hasOwn(publicState, "choices"), false);
  assert.equal(JSON.stringify(publicState).includes("scissors"), false);
  assert.equal(publicRpsState(state, 1).ownChoice, "scissors");
  const counting = chooseRps(state, 0, 1, "rock", time + 2);
  assert.equal(counting.phase, "countdown");
  assert.deepEqual(counting.scores, [0, 0]);
  assert.deepEqual(counting.rounds, []);
  assert.equal(JSON.stringify(publicRpsState(counting, 0)).includes("scissors"), false);
  assert.deepEqual(reconcileRps(counting, time + 2 + rpsRules.countdownMs - 1), counting);
  const revealed = reveal(counting);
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
  let state = reveal(chooseRps(chooseRps(start(), 0, 1, "rock", time + 1), 1, 1, "rock", time + 2));
  assert.deepEqual(state.scores, [0, 0]);
  assert.equal(state.phase, "reveal");
  state = reconcileRps(state, time + 2 + rpsRules.countdownMs + rpsRules.revealMs);
  assert.equal(state.round, 2);
  assert.equal(state.phase, "choosing");
  assert.deepEqual(state.choices, [null, null]);
});
test("best of five remains active at two wins and ends at three", () => {
  let state = start();
  for (let round = 1; round <= 3; round++) {
    const now = time + (round - 1) * 6000;
    state = chooseRps(chooseRps(state, 0, round, "rock", now + 1), 1, round, "scissors", now + 2);
    assert.equal(state.phase, "countdown");
    assert.equal(state.winner, null);
    state = reveal(state);
    if (round < 3) {
      assert.equal(state.phase, "reveal");
      assert.deepEqual(state.scores, [round, 0]);
      state = reconcileRps(state, Date.parse(state.revealEndsAt));
    }
  }
  assert.equal(state.phase, "finished");
  assert.equal(state.winner, 0);
  assert.deepEqual(state.scores, [3, 0]);
  assert.match(state.reason, /Best of five/);
  assert.throws(() => chooseRps(state, 1, 3, "rock", time + 15003), /ended/);
});

test("best of five supports a full five-deciding-round match ending three to two", () => {
  let state = start();
  for (const [index, winner] of [0, 1, 0, 1, 0].entries()) {
    const now = time + index * 6000;
    state = reveal(chooseRps(chooseRps(state, 0, index + 1, winner === 0 ? "rock" : "scissors", now + 1), 1, index + 1, winner === 0 ? "scissors" : "rock", now + 2));
    if (index < 4) {
      assert.equal(state.phase, "reveal");
      state = reconcileRps(state, Date.parse(state.revealEndsAt));
    }
  }
  assert.equal(state.phase, "finished");
  assert.deepEqual(state.scores, [3, 2]);
  assert.equal(state.winner, 0);
});

test("ties do not count towards the best of five or trigger the old nine-round limit", () => {
  let state = start();
  for (let index = 0; index < 10; index++) {
    state = reveal(chooseRps(chooseRps(state, 0, index + 1, "paper", time + index * 6000 + 1), 1, index + 1, "paper", time + index * 6000 + 2));
    assert.equal(state.phase, "reveal");
    assert.deepEqual(state.scores, [0, 0]);
    state = reconcileRps(state, Date.parse(state.revealEndsAt));
  }
  assert.equal(state.round, 11);
  assert.equal(state.phase, "choosing");
});
test("round expiry awards only a locked-in player and inactivity ends the match", () => {
  const state = reveal(reconcileRps(chooseRps(start(), 1, 1, "paper", time + 1), time + 30_000));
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
  assert.equal(reconcileRps(start(), time + rpsRules.matchSeconds * 1000).phase, "finished");
  const forfeited = forfeitRps(start(), 0);
  assert.equal(forfeited.winner, 1);
  assert.deepEqual(forfeitRps(forfeited, 1), forfeited);
});

test("countdown choices are immutable, repeated locks do not restart it, and resolution scores once", () => {
  const state = chooseRps(chooseRps(start(), 0, 1, "rock", time + 1), 1, 1, "scissors", time + 2);
  assert.deepEqual(chooseRps(state, 0, 1, "rock", time + 1000), state);
  assert.throws(() => chooseRps(state, 0, 1, "paper", time + 1000), /already locked/);
  const resolved = reveal(state);
  assert.deepEqual(reconcileRps(resolved, time + 3100).scores, [1, 0]);
  assert.equal(resolved.rounds.length, 1);
});

test("locked moves settle after a countdown crossing the match deadline", () => {
  const end = time + rpsRules.matchSeconds * 1000;
  const initial = { ...start(), roundEndsAt: new Date(end).toISOString() };
  const state = chooseRps(chooseRps(initial, 0, 1, "rock", end - 1000), 1, 1, "scissors", end - 999);
  assert.equal(reconcileRps(state, end).phase, "countdown");
  const resolved = reveal(state);
  assert.equal(resolved.phase, "finished");
  assert.deepEqual(resolved.scores, [1, 0]);
  assert.equal(resolved.winner, 0);
});

test("persisted pre-countdown states remain compatible", () => {
  const legacy = { ...start() };
  delete legacy.countdownEndsAt;
  const state = chooseRps(chooseRps(legacy, 0, 1, "paper", time + 1), 1, 1, "rock", time + 2);
  assert.equal(state.phase, "countdown");
  assert.deepEqual(reveal(state).scores, [1, 0]);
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

test("RPS hand selection submits the clicked choice directly without an extra lock button", () => {
  const game = readFileSync(new URL("../src/app/games/rock-paper-scissors/[matchId]/rps-game.tsx", import.meta.url), "utf8");
  assert.match(game, /onClick=\{\(\) => void action\("choose", choice\)\}/);
  assert.match(game, /if \(busy\.current\) return/);
  assert.match(game, /choice: choice \?\? null/);
  assert.match(game, /disabled=\{!choosing \|\| locked \|\| pending\}/);
  assert.match(game, /setSubmittingChoice\(null\)/);
  assert.doesNotMatch(game, /setSelection|Lock in<\/Button>/);
  assert.equal(rpsRules.winsRequired, 3);
  assert.equal(rpsRules.matchSeconds, 300);
});
test("RPS art is bundled original SVG with no external resources", () => {
  for (const name of ["rock", "paper", "scissors", "versus", "hidden", "rave-wars"]) {
    const svg = readFileSync(new URL(`../public/games/rps/${name}.svg`, import.meta.url), "utf8");
    assert.match(svg, /viewBox/);
    assert.doesNotMatch(svg, /<script|onload=|href=|<foreignObject/);
  }
});
