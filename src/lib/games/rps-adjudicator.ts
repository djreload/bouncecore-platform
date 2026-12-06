// Typed, two-player adaptation of @lucadv/rock-paper-scissors 1.1.0 (ISC).
// The unused random opponent dependency is deliberately not included.
// Source/license: docs/licenses/rock-paper-scissors.txt.
export type RpsChoice = "rock" | "paper" | "scissors";
const truth = { rock: { beats: "scissors" }, scissors: { beats: "paper" }, paper: { beats: "rock" } } as const;

export function adjudicateRps(player1Move: RpsChoice, player2Move: RpsChoice) {
  if (player1Move === player2Move) return { winner: null, message: "Draw" } as const;
  return truth[player1Move].beats === player2Move
    ? { winner: 0, message: `${player1Move} beats ${player2Move}` } as const
    : { winner: 1, message: `${player2Move} beats ${player1Move}` } as const;
}
