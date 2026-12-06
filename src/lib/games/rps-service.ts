import { Prisma, type RpsMatch } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { chatPresenceOnlineMs } from "@/lib/chat/chat-presence-core";
import { assertUserCanPostInChat } from "@/lib/chat/moderation-service";
import { publishChatRoomChanged } from "@/lib/chat/chat-realtime";
import { getNotificationDeliveryPreferencesForUser } from "@/lib/account/notification-preferences-service";
import { queueMobilePushForNotification } from "@/lib/mobile/account-notification-push-service";
import { chooseRps, createRpsState, forfeitRps, publicRpsState, reconcileRps, rpsRules, startRps, type RpsState } from "@/lib/games/rps-core";
import { gameChallengeHref, type GameChallengeSummary } from "@/lib/games/challenge-core";

const includeRoom = { room: { select: { slug: true, name: true } } } as const;
type MatchRow = RpsMatch & { room: { slug: string; name: string } };
const jsonState = (state: RpsState) => state as unknown as Prisma.InputJsonValue;
function stateOf(match: RpsMatch) { return match.state as unknown as RpsState; }
function playerIndex(match: RpsMatch, userId: string): 0 | 1 {
  if (userId === match.challengerId) return 0;
  if (userId === match.targetId) return 1;
  throw new Error("This private match is not available to you.");
}

function view(match: MatchRow, userId: string) {
  const player = playerIndex(match, userId);
  return {
    id: match.id, status: match.status, roomSlug: match.room.slug,
    expiresAt: match.expiresAt.toISOString(), serverTime: new Date().toISOString(),
    currentUserRole: player === 0 ? "challenger" as const : "target" as const,
    players: [{ userId: match.challengerId, displayName: match.challengerDisplayName }, { userId: match.targetId, displayName: match.targetDisplayName }],
    playerIndex: player, state: publicRpsState(stateOf(match), player)
  };
}
export type RpsMatchView = ReturnType<typeof view>;

async function toast(transaction: Prisma.TransactionClient, match: Pick<RpsMatch, "id" | "roomId">, body: string, userId: string | null) {
  await transaction.chatMessage.create({ data: { body, kind: "game", mediaSource: "rock-paper-scissors", mediaSourceId: match.id, roomId: match.roomId, userId } });
}

export async function createRpsChallenge(roomId: string, challengerId: string, targetId: string) {
  if (!targetId || challengerId === targetId) throw new Error("Choose another online player.");
  await assertUserCanPostInChat(challengerId, roomId);
  await assertUserCanPostInChat(targetId, roomId);
  await reconcileRpsMatches(challengerId);
  await reconcileRpsMatches(targetId);
  const result = await prisma.$transaction(async (transaction) => {
    // Sorted user locks prevent simultaneous invitations from bypassing the busy check.
    await transaction.$queryRaw(Prisma.sql`SELECT "id" FROM "User" WHERE "id" IN (${Prisma.join([challengerId, targetId].sort())}) ORDER BY "id" FOR UPDATE`);
    const users = await transaction.user.findMany({ where: { id: { in: [challengerId, targetId] }, status: "active", emailVerifiedAt: { not: null } }, select: { id: true, displayName: true } });
    const challenger = users.find((user) => user.id === challengerId);
    const target = users.find((user) => user.id === targetId);
    const now = new Date();
    if (!challenger || !target) throw new Error("That player is not available.");
    const active = await transaction.authSession.findFirst({ where: { userId: targetId, revokedAt: null, expiresAt: { gt: now }, updatedAt: { gte: new Date(now.getTime() - chatPresenceOnlineMs) } }, select: { id: true } });
    if (!active) throw new Error("Choose someone who is online and active right now.");
    const blocked = await transaction.directMessageBlock.findFirst({ where: { OR: [{ blockerId: challengerId, blockedUserId: targetId }, { blockerId: targetId, blockedUserId: challengerId }] }, select: { id: true } });
    if (blocked) throw new Error("You cannot challenge that player.");
    const busy = await transaction.rpsMatch.findFirst({ where: { status: { in: ["pending", "active"] }, OR: [{ challengerId: { in: [challengerId, targetId] } }, { targetId: { in: [challengerId, targetId] } }] }, select: { id: true } });
    if (busy) throw new Error("One of you already has a pending or active Rock, Paper, Scissors match.");
    const recent = await transaction.rpsMatch.findFirst({ where: { challengerId, createdAt: { gt: new Date(now.getTime() - 10_000) } }, select: { id: true } });
    if (recent) throw new Error("Wait a few seconds before sending another challenge.");
    const match = await transaction.rpsMatch.create({ data: { roomId, challengerId, targetId, challengerDisplayName: challenger.displayName, targetDisplayName: target.displayName, state: jsonState(createRpsState()), expiresAt: new Date(now.getTime() + rpsRules.inviteSeconds * 1000) }, include: includeRoom });
    await toast(transaction, match, `${challenger.displayName} challenged ${target.displayName} to Rock, Paper, Scissors.`, challengerId);
    const notification = await transaction.notification.create({ data: { userId: targetId, type: "chat.game.challenge", title: `${challenger.displayName} challenged you to Rock, Paper, Scissors`, body: "Best of five: first to three wins. Free to play. Accept or decline your invitation.", actionUrl: gameChallengeHref("rock-paper-scissors", match.id), dedupeKey: `chat.game.challenge:${match.id}:${targetId}` }, select: { id: true } });
    return { match, notification };
  });
  await publishChatRoomChanged(roomId);
  try {
    const preferences = await getNotificationDeliveryPreferencesForUser(targetId, "chat.game.challenge");
    if (preferences.push) await queueMobilePushForNotification({ notificationId: result.notification.id, userId: targetId });
  } catch (error) { console.error("[rps] Challenge push could not be queued", error); }
  return view(result.match, challengerId);
}

type MatchAction = "read" | "accept" | "decline" | "cancel" | "choose" | "forfeit";
export async function updateRpsMatch(id: string, userId: string | null, action: MatchAction, choice?: unknown, round?: number) {
  const result = await prisma.$transaction(async (transaction) => {
    await transaction.$queryRaw(Prisma.sql`SELECT "id" FROM "RpsMatch" WHERE "id" = ${id} FOR UPDATE`);
    const match = await transaction.rpsMatch.findUnique({ where: { id }, include: includeRoom });
    if (!match) throw new Error("Match not found.");
    const player = userId ? playerIndex(match, userId) : null;
    const now = Date.now();
    let state = stateOf(match);
    let status = match.status;
    let acceptedAt = match.acceptedAt;
    let message: string | null = null;
    if (status === "pending" && now >= match.expiresAt.getTime()) status = "expired";
    if (status === "active") state = reconcileRps(state, now);
    if (action === "accept") {
      if (player !== 1 || status !== "pending") throw new Error("This invitation is no longer available to accept.");
      state = startRps(state, now); status = "active"; acceptedAt = new Date(now);
      message = `${match.targetDisplayName} accepted ${match.challengerDisplayName}'s Rock, Paper, Scissors challenge.`;
    } else if (action === "decline" || action === "cancel") {
      if (status !== "pending" || player !== (action === "decline" ? 1 : 0)) throw new Error("This invitation cannot be changed.");
      status = action === "decline" ? "declined" : "cancelled";
    } else if (action === "choose") {
      if (player === null || status !== "active" || state.phase === "finished") throw new Error("This match is no longer active.");
      state = chooseRps(state, player, round ?? -1, choice, now);
    } else if (action === "forfeit") {
      if (player === null || status !== "active") throw new Error("This match is no longer active.");
      state = forfeitRps(state, player);
    }
    if (state.phase === "finished" && status === "active") {
      status = "finished";
      const winner = state.winner === 0 ? match.challengerDisplayName : match.targetDisplayName;
      message = state.winner === null
        ? `${match.challengerDisplayName} and ${match.targetDisplayName} drew at Rock, Paper, Scissors (${state.scores.join(" - ")}).`
        : `${winner} won Rock, Paper, Scissors against ${state.winner === 0 ? match.targetDisplayName : match.challengerDisplayName} (${state.scores.join(" - ")}).`;
    }
    if (status !== match.status && state.revision === stateOf(match).revision) state = { ...state, revision: state.revision + 1 };
    const changed = status !== match.status || state.revision !== stateOf(match).revision;
    const updated = changed ? await transaction.rpsMatch.update({ where: { id }, data: { status, acceptedAt, state: jsonState(state), endedAt: ["finished", "declined", "cancelled", "expired"].includes(status) ? new Date(now) : null }, include: includeRoom }) : match;
    if (message) await toast(transaction, match, message, userId);
    return { match: updated, announced: Boolean(message) };
  });
  if (result.announced) await publishChatRoomChanged(result.match.roomId);
  return userId ? view(result.match, userId) : null;
}

export async function reconcileRpsMatches(userId?: string) {
  const rows = await prisma.rpsMatch.findMany({ where: { status: { in: ["pending", "active"] }, ...(userId ? { OR: [{ challengerId: userId }, { targetId: userId }] } : { OR: [{ status: "active" }, { expiresAt: { lte: new Date() } }] }) }, select: { id: true }, orderBy: { updatedAt: "asc" }, take: 100 });
  for (const row of rows) await updateRpsMatch(row.id, null, "read");
  return { checked: rows.length };
}

export async function getRpsChallenges(userId: string): Promise<GameChallengeSummary[]> {
  await reconcileRpsMatches(userId);
  const matches = await prisma.rpsMatch.findMany({ where: { status: { in: ["pending", "active"] }, OR: [{ challengerId: userId }, { targetId: userId }] }, include: includeRoom, orderBy: { createdAt: "asc" }, take: 10 });
  return matches.map((match) => ({ id: match.id, gameId: "rock-paper-scissors", href: gameChallengeHref("rock-paper-scissors", match.id), challengerDisplayName: match.challengerDisplayName, targetDisplayName: match.targetDisplayName, currentUserRole: match.challengerId === userId ? "challenger" : "target", costStars: 0, createdAt: match.createdAt.toISOString(), expiresAt: match.expiresAt.toISOString(), levelName: "Rock, Paper, Scissors", matchDurationSeconds: rpsRules.matchSeconds, turnDurationSeconds: rpsRules.roundSeconds, roomSlug: match.room.slug, status: match.status as GameChallengeSummary["status"] }));
}
