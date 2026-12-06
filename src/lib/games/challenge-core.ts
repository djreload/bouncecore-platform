import type { RaveWarChallengeSummary } from "@/lib/rave-wars/rave-war-types";

export const challengeGames = [
  { id: "rock-paper-scissors", name: "Rock, Paper, Scissors", image: "/games/rps/versus.svg", description: "Best of five: first to three wins. Choosing a hand locks it in.", href: "/games/rock-paper-scissors" },
  { id: "rave-wars", name: "Rave Wars", image: "/games/rps/rave-wars.svg", description: "Private turn-based battle with your existing war rules.", href: "/chat" }
] as const;
export type ChallengeGameId = typeof challengeGames[number]["id"];
export type GameChallengeSummary = RaveWarChallengeSummary & { gameId: ChallengeGameId; href: string };
export const challengePickerEvent = "bouncecore:challenge-picker";
export const challengesChangedEvent = "bouncecore:challenges-changed";
export function gameChallengeHref(gameId: ChallengeGameId, id: string) {
  return gameId === "rave-wars" ? `/rave-wars/${encodeURIComponent(id)}` : `/games/rock-paper-scissors/${encodeURIComponent(id)}`;
}
