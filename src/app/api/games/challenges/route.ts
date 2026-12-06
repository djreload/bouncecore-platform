import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { appOrigin } from "@/lib/http/app-url";
import { getPublicChatPresence } from "@/lib/chat/chat-service";
import { acceptRaveWarChallenge, cancelRaveWarChallenge, createRaveWarChallenge, declineRaveWarChallenge, getPendingRaveWarChallenges, getRaveWarReadiness, getRaveWarSettings } from "@/lib/rave-wars/rave-war-service";
import { createRpsChallenge, getRpsChallenges, updateRpsMatch } from "@/lib/games/rps-service";
import { challengeGames, gameChallengeHref, type GameChallengeSummary } from "@/lib/games/challenge-core";
import { consumeRateLimit } from "@/lib/security/request-rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const json = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET(request: Request) {
  const url = new URL(request.url);
  const user = await getCurrentUser();
  if (!user) return url.searchParams.get("compose") === "1" ? json({ error: "Sign in to challenge a player." }, 401) : json({ authenticated: false, challenges: [] });
  try {
    if (url.searchParams.get("compose") === "1") {
      const room = await prisma.chatRoom.findFirstOrThrow({ where: url.searchParams.get("roomId") ? { id: url.searchParams.get("roomId")! } : { slug: "live" }, select: { id: true } });
      const settings = await getRaveWarSettings();
      const [users, readiness, wallet] = await Promise.all([getPublicChatPresence(room.id, user.id), getRaveWarReadiness(user.id, settings), prisma.starWallet.findUnique({ where: { userId: user.id }, select: { balance: true } })]);
      return json({ roomId: room.id, currentUserId: user.id, users: users.filter((person) => person.id !== user.id && person.status === "online"), games: challengeGames.map((game) => ({ ...game, costStars: game.id === "rave-wars" ? readiness.effectiveCostStars : 0, disabledReason: game.id !== "rave-wars" ? null : !settings.enabled ? "Rave Wars are disabled." : readiness.remainingCooldownSeconds ? `Ready in ${readiness.remainingCooldownSeconds}s.` : readiness.effectiveCostStars > (wallet?.balance ?? 0) ? "Not enough stars." : null })) });
    }
    const [wars, rps] = await Promise.all([getPendingRaveWarChallenges(user.id), getRpsChallenges(user.id)]);
    const challenges: GameChallengeSummary[] = [...wars.map((war) => ({ ...war, gameId: "rave-wars" as const, href: gameChallengeHref("rave-wars", war.id) })), ...rps];
    return json({ authenticated: true, challenges });
  } catch (error) { console.error("[games] Challenge list failed", error); return json({ error: "Game challenges could not load." }, 500); }
}

export async function POST(request: Request) {
  if ((request.headers.get("origin") && request.headers.get("origin") !== appOrigin(request)) || request.headers.get("sec-fetch-site") === "cross-site") return json({ error: "Send challenges from this site." }, 403);
  const user = await getCurrentUser();
  if (!user) return json({ error: "Sign in to challenge a player." }, 401);
  const rate = await consumeRateLimit({ scope: "game-challenges", identifier: user.id, limit: 20, windowSeconds: 60 });
  if (!rate.allowed) return json({ error: "Too many challenges. Try again shortly." }, 429);
  try {
    const payload = await request.json();
    const { action, gameId, id } = payload ?? {};
    if (gameId !== "rave-wars" && gameId !== "rock-paper-scissors") throw new Error("Choose a valid game.");
    if (!["create", "accept", "decline", "cancel"].includes(action)) throw new Error("Choose a valid challenge action.");
    let match;
    if (action === "create") {
      if (typeof payload.targetUserId !== "string") throw new Error("Choose an online opponent.");
      const room = await prisma.chatRoom.findFirstOrThrow({ where: typeof payload.roomId === "string" && payload.roomId ? { id: payload.roomId } : { slug: "live" }, select: { id: true } });
      match = gameId === "rave-wars" ? await createRaveWarChallenge(room.id, user.id, payload.targetUserId) : await createRpsChallenge(room.id, user.id, payload.targetUserId);
    } else {
      if (typeof id !== "string" || id.length > 100) throw new Error("Choose a valid challenge.");
      if (gameId === "rock-paper-scissors") match = await updateRpsMatch(id, user.id, action);
      else match = await (action === "accept" ? acceptRaveWarChallenge : action === "decline" ? declineRaveWarChallenge : cancelRaveWarChallenge)(id, user.id);
    }
    return json({ challenge: { id: match!.id, gameId, href: gameChallengeHref(gameId, match!.id) } });
  } catch (error) { return json({ error: error instanceof Error ? error.message : "Challenge failed." }, 400); }
}
