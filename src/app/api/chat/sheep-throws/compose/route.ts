import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { hasRole } from "@/lib/auth/rbac";
import { getPublicChatPresence } from "@/lib/chat/chat-service";
import { createChatSheepThrowBatch, getChatSheepThrowReadiness, getSheepThrowSettings } from "@/lib/chat/sheep-throw-service";
import { getAvailableSheepThrowSprites } from "@/lib/chat/sheep-throw-settings";
import type { SheepThrowComposerData, SheepThrowGroupReceipt } from "@/lib/chat/sheep-throw-compose";
import { prisma } from "@/lib/db/prisma";
import { appOrigin } from "@/lib/http/app-url";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store, max-age=0" } });
}

async function liveRoom() {
  const room = await prisma.chatRoom.findUnique({ where: { slug: "live" }, select: { id: true } });
  if (!room) {
    throw new Error("Live chat is not available right now.");
  }
  return room;
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Sign in to throw." }, 401);
  if (!hasRole(user, "supporter")) return json({ error: "Throwing is a Supporter/VIP perk." }, 403);

  try {
    const [room, settings, wallet] = await Promise.all([
      liveRoom(),
      getSheepThrowSettings(),
      prisma.starWallet.findUnique({ where: { userId: user.id }, select: { balance: true } })
    ]);
    const [readiness, users] = await Promise.all([
      getChatSheepThrowReadiness(user.id, settings),
      getPublicChatPresence(room.id, user.id)
    ]);
    const data: SheepThrowComposerData = {
      balance: wallet?.balance ?? 0,
      freeThrowAvailable: readiness.freeThrowAvailable,
      remainingCooldownSeconds: readiness.remainingCooldownSeconds,
      settings: { enabled: settings.enabled, costStars: settings.costStars, cooldownSeconds: settings.cooldownSeconds },
      sprites: getAvailableSheepThrowSprites(settings),
      users
    };
    return json(data);
  } catch {
    return json({ error: "Throw options could not load. Please try again." }, 500);
  }
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if ((origin && origin !== appOrigin(request)) || request.headers.get("sec-fetch-site") === "cross-site") {
    return json({ error: "This throw must be sent from the site." }, 403);
  }

  const user = await getCurrentUser();
  if (!user) return json({ error: "Sign in to throw." }, 401);
  if (!hasRole(user, "supporter")) return json({ error: "Throwing is a Supporter/VIP perk." }, 403);

  try {
    const payload = await request.json();
    if (!payload || typeof payload !== "object" || typeof payload.spriteId !== "string") {
      return json({ error: "Choose a throwable and online recipients." }, 400);
    }
    const room = await liveRoom();
    const result = await createChatSheepThrowBatch(room.id, user.id, payload.targetUserIds, payload.spriteId);
    const receipt: SheepThrowGroupReceipt = {
      balance: result.balance,
      costStars: result.costStars,
      cooldownSeconds: result.cooldownSeconds,
      latestThrowAt: result.throws.at(-1)!.sheepThrow.createdAt.toISOString(),
      recipientCount: result.throws.length
    };
    return json({ status: "success", receipt });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Your throw could not be sent." }, 400);
  }
}
