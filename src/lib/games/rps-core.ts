import { adjudicateRps, type RpsChoice } from "./rps-adjudicator";
export type { RpsChoice } from "./rps-adjudicator";

export const rpsChoices = ["rock", "paper", "scissors"] as const;
export const rpsRules = { winsRequired: 3, roundSeconds: 30, matchSeconds: 300, inviteSeconds: 300, countdownMs: 1250, revealMs: 2500 } as const;
export type RpsRound = { number: number; choices: [RpsChoice | null, RpsChoice | null]; winner: 0 | 1 | null; message: string };
export type RpsState = {
  version: 1;
  round: number;
  scores: [number, number];
  choices: [RpsChoice | null, RpsChoice | null];
  rounds: RpsRound[];
  phase: "choosing" | "countdown" | "reveal" | "finished";
  roundEndsAt: string | null;
  matchEndsAt: string | null;
  revealEndsAt: string | null;
  countdownEndsAt?: string | null;
  winner: 0 | 1 | null;
  reason: string | null;
  revision: number;
};

export function createRpsState(): RpsState {
  return { version: 1, round: 1, scores: [0, 0], choices: [null, null], rounds: [], phase: "choosing", roundEndsAt: null, matchEndsAt: null, revealEndsAt: null, countdownEndsAt: null, winner: null, reason: null, revision: 0 };
}

export function parseRpsChoice(value: unknown): RpsChoice {
  if (!rpsChoices.includes(value as RpsChoice)) throw new Error("Choose rock, paper or scissors.");
  return value as RpsChoice;
}

export function rpsCountdownStep(endsAt: string | null | undefined, now: number): number {
  const remaining = endsAt ? Date.parse(endsAt) - now : 0;
  return Number.isFinite(remaining) ? Math.min(3, Math.max(0, Math.ceil(remaining * 3 / rpsRules.countdownMs))) : 0;
}

const deadline = (time: number, seconds: number) => new Date(time + seconds * 1000).toISOString();
const scoreWinner = (scores: [number, number]) => scores[0] === scores[1] ? null : scores[0] > scores[1] ? 0 : 1;

export function startRps(state: RpsState, now: number): RpsState {
  return { ...state, matchEndsAt: deadline(now, rpsRules.matchSeconds), roundEndsAt: deadline(now, rpsRules.roundSeconds), revision: state.revision + 1 };
}

function finish(state: RpsState, winner: 0 | 1 | null, reason: string): RpsState {
  return { ...state, phase: "finished", choices: [null, null], winner, reason, roundEndsAt: null, revealEndsAt: null, countdownEndsAt: null, revision: state.revision + 1 };
}

function beginCountdown(state: RpsState, now: number): RpsState {
  return { ...state, phase: "countdown", countdownEndsAt: deadline(now, rpsRules.countdownMs / 1000), roundEndsAt: null, revision: state.revision + 1 };
}

function resolveRound(state: RpsState, now: number): RpsState {
  const [first, second] = state.choices;
  const result = first && second ? adjudicateRps(first, second)
    : { winner: first ? 0 as const : second ? 1 as const : null, message: "Opponent did not lock in before the timer ended" };
  const scores: [number, number] = [...state.scores];
  if (result.winner !== null) scores[result.winner]++;
  const next: RpsState = { ...state, scores, rounds: [...state.rounds, { number: state.round, choices: [...state.choices], ...result }], phase: "reveal", countdownEndsAt: null, revealEndsAt: deadline(now, rpsRules.revealMs / 1000), revision: state.revision + 1 };
  if (scores.some((score) => score >= rpsRules.winsRequired)) return finish(next, scoreWinner(scores), "Best of five: first to three wins");
  return next;
}

export function reconcileRps(state: RpsState, now: number): RpsState {
  if (state.phase === "finished" || !state.matchEndsAt) return state;
  // Moves locked before the match deadline finish their reveal before settling the match.
  if (state.phase === "countdown") {
    if (state.countdownEndsAt && now < Date.parse(state.countdownEndsAt)) return state;
    const resolved = resolveRound(state, now);
    return resolved.phase !== "finished" && now >= Date.parse(state.matchEndsAt) ? finish(resolved, scoreWinner(resolved.scores), "Match timer ended") : resolved;
  }
  if (now >= Date.parse(state.matchEndsAt)) return finish(state, scoreWinner(state.scores), "Match timer ended");
  if (state.phase === "reveal" && state.revealEndsAt && now >= Date.parse(state.revealEndsAt)) {
    return { ...state, round: state.round + 1, choices: [null, null], phase: "choosing", revealEndsAt: null, roundEndsAt: deadline(now, rpsRules.roundSeconds), revision: state.revision + 1 };
  }
  if (state.phase === "choosing" && state.roundEndsAt && now >= Date.parse(state.roundEndsAt)) {
    return state.choices.some(Boolean) ? beginCountdown(state, now) : finish(state, scoreWinner(state.scores), "No choices submitted before the timer ended");
  }
  return state;
}

export function chooseRps(state: RpsState, player: 0 | 1, round: number, choice: unknown, now: number): RpsState {
  const parsed = parseRpsChoice(choice);
  const current = reconcileRps(state, now);
  if (current.phase === "finished") throw new Error("This match has ended.");
  if (round !== current.round) throw new Error("That round has ended. Choose again for the current round.");
  if (current.choices[player] === parsed) return current;
  if (current.phase !== "choosing" || current.choices[player]) throw new Error("Your choice is already locked in.");
  const choices: RpsState["choices"] = [...current.choices];
  choices[player] = parsed;
  const next = { ...current, choices, revision: current.revision + 1 };
  return choices.every(Boolean) ? beginCountdown(next, now) : next;
}

export function forfeitRps(state: RpsState, player: 0 | 1): RpsState {
  return state.phase === "finished" ? state : finish(state, player === 0 ? 1 : 0, "Opponent left the match");
}

// Explicit projection: a locked opponent choice must never enter a response.
export function publicRpsState(state: RpsState, player: 0 | 1) {
  const { choices, ...visible } = state;
  return { ...visible, ownChoice: choices[player], opponentLocked: Boolean(choices[player === 0 ? 1 : 0]) };
}
