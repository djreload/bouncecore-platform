import type { Prisma } from "@prisma/client";
import { writeAuditLog } from "@/lib/auth/audit";
import { normalizeRoles } from "@/lib/auth/role-normalize";
import { hasPermission, hasRole } from "@/lib/auth/rbac";
import { publishChatRoomChanged } from "@/lib/chat/chat-realtime";
import { chatPresenceOnlineMs } from "@/lib/chat/chat-presence-core";
import { getActiveChatBan } from "@/lib/chat/moderation-service";
import { queueChatSheepThrowNotification } from "@/lib/chat/sheep-throw-notification-service";
import {
  defaultSheepThrowSettings,
  formatSheepThrowToast,
  getSheepThrowSprite,
  normalizeSheepThrowSettings,
  normalizeSheepThrowSettingsInput,
  remainingSheepThrowCooldownSeconds,
  type SheepThrowSprite,
  type SheepThrowSettings,
  type SheepThrowSettingsInput
} from "@/lib/chat/sheep-throw-settings";
import { prisma } from "@/lib/db/prisma";
import { normalizeSheepThrowRecipients, sheepThrowGroupCost } from "@/lib/chat/sheep-throw-batch-core";

const sheepThrowSettingsKey = "chat.sheep_throw";
const sheepThrowRetentionMs = 24 * 60 * 60 * 1000;
const sheepThrowDeliveryMinimumMs = 2 * 60 * 1000;
const sheepThrowDeliveryMinimumEvents = 24;

export type ChatSheepThrowSummary = {
  id: string;
  createdAt: string;
  sprite: SheepThrowSprite;
  throwerDisplayName: string;
  targetDisplayName: string | null;
};

export type ChatSheepThrowOverlayData = {
  settings: SheepThrowSettings;
  recentThrows: ChatSheepThrowSummary[];
};

export type ChatSheepThrowReadiness = {
  effectiveCostStars: number;
  freeThrowAvailable: boolean;
  latestThrowAt: string | null;
  remainingCooldownSeconds: number;
};

async function assertUserCanThrowSheep(userId: string, roomId: string) {
  const [ban, room, user] = await Promise.all([
    getActiveChatBan(userId, roomId),
    prisma.chatRoom.findUniqueOrThrow({
      where: {
        id: roomId
      },
      select: {
        id: true,
        lockedAt: true,
        name: true,
        slug: true
      }
    }),
    prisma.user.findUniqueOrThrow({
      where: {
        id: userId
      },
      include: {
        roles: {
          include: {
            role: true
          }
        }
      }
    })
  ]);
  const roles = normalizeRoles(user.roles.map((userRole) => userRole.role.name));

  if (!hasRole({ roles }, "supporter")) {
    throw new Error("Only supporters can throw sheep.");
  }

  if (ban) {
    throw new Error(
      ban.expiresAt
        ? `You are banned from chat until ${new Date(ban.expiresAt).toLocaleString("en-GB")}.`
        : "You are permanently banned from chat."
    );
  }

  const result = {
    room,
    throwerDisplayName: user.displayName
  };

  if (!room.lockedAt) {
    return result;
  }

  if (!hasPermission({ roles }, "moderation.use")) {
    throw new Error(`${room.name} is locked by moderation.`);
  }

  return result;
}

async function pruneExpiredSheepThrows() {
  await prisma.chatSheepThrow.deleteMany({
    where: {
      createdAt: {
        lt: new Date(Date.now() - sheepThrowRetentionMs)
      }
    }
  });
}

async function currentOpenStreamSession() {
  return prisma.streamSession.findFirst({
    where: {
      endedAt: null
    },
    orderBy: {
      startedAt: "desc"
    },
    select: {
      id: true,
      startedAt: true
    }
  });
}

async function hasUsedFreeSheepThrowInCurrentStream(userId: string) {
  const session = await currentOpenStreamSession();

  if (!session) {
    return true;
  }

  const throwCount = await prisma.chatSheepThrow.count({
    where: {
      createdAt: {
        gte: session.startedAt
      },
      throwerId: userId
    }
  });

  return throwCount > 0;
}

async function resolveActiveTargetUser(
  throwerId: string,
  targetUserId: string,
  targetMessageId: string | null,
  db: Prisma.TransactionClient = prisma
) {
  if (targetUserId === throwerId) {
    throw new Error("Choose someone else to throw at.");
  }

  const target = await db.user.findUnique({
    where: {
      id: targetUserId
    },
    select: {
      displayName: true,
      emailVerifiedAt: true,
      id: true,
      status: true
    }
  });

  if (!target?.emailVerifiedAt || target.status !== "active") {
    throw new Error("That chat user is not available for sheep throws.");
  }

  const activeTargetSession = await db.authSession.findFirst({
    where: {
      expiresAt: {
        gt: new Date()
      },
      revokedAt: null,
      updatedAt: {
        gte: new Date(Date.now() - chatPresenceOnlineMs)
      },
      userId: target.id
    },
    select: {
      id: true
    }
  });

  if (!activeTargetSession) {
    throw new Error("Sheep can only be thrown at users who are online and active right now.");
  }

  return {
    targetDisplayName: target.displayName,
    targetMessageId,
    targetUserId: target.id
  };
}

async function resolveTarget(
  roomId: string,
  throwerId: string,
  messageId?: string | null,
  targetUserIdInput?: string | null,
  db: Prisma.TransactionClient = prisma
) {
  const normalizedMessageId = messageId?.trim();

  if (normalizedMessageId) {
    const message = await db.chatMessage.findFirst({
      where: {
        deletedAt: null,
        id: normalizedMessageId,
        roomId
      },
      select: {
        id: true,
        userId: true
      }
    });

    if (!message) {
      throw new Error("That chat message is no longer available.");
    }

    if (!message.userId) {
      throw new Error("Choose a signed-in chat user to throw at.");
    }

    return resolveActiveTargetUser(throwerId, message.userId, message.id, db);
  }

  const normalizedTargetUserId = targetUserIdInput?.trim();

  if (!normalizedTargetUserId) {
    throw new Error("Choose a chat user to throw at.");
  }

  return resolveActiveTargetUser(throwerId, normalizedTargetUserId, null, db);
}

export async function getSheepThrowSettings() {
  const setting = await prisma.appSetting.findUnique({
    where: {
      key: sheepThrowSettingsKey
    }
  });

  return normalizeSheepThrowSettings(setting?.value);
}

export async function updateSheepThrowSettings(input: SheepThrowSettingsInput, actorId: string) {
  const settings = normalizeSheepThrowSettingsInput(input);

  await prisma.appSetting.upsert({
    where: {
      key: sheepThrowSettingsKey
    },
    update: {
      description: "Chat sheep throw overlay and cooldown settings.",
      isSecret: false,
      value: settings
    },
    create: {
      key: sheepThrowSettingsKey,
      description: "Chat sheep throw overlay and cooldown settings.",
      isSecret: false,
      value: settings
    }
  });

  await writeAuditLog({
    actorId,
    action: "chat.sheep_throw.settings.update",
    target: `app-setting:${sheepThrowSettingsKey}`,
    severity: "info",
    metadata: settings
  });

  return settings;
}

export async function getChatSheepThrowReadiness(
  userId?: string | null,
  providedSettings?: SheepThrowSettings
): Promise<ChatSheepThrowReadiness> {
  if (!userId) {
    return {
      effectiveCostStars: providedSettings?.costStars ?? defaultSheepThrowSettings.costStars,
      freeThrowAvailable: false,
      latestThrowAt: null,
      remainingCooldownSeconds: 0
    };
  }

  await pruneExpiredSheepThrows();

  const [settings, latestThrow, usedFreeThrow] = await Promise.all([
    providedSettings ? Promise.resolve(providedSettings) : getSheepThrowSettings(),
    prisma.chatSheepThrow.findFirst({
      where: {
        throwerId: userId
      },
      orderBy: {
        createdAt: "desc"
      },
      select: {
        createdAt: true
      }
    }),
    hasUsedFreeSheepThrowInCurrentStream(userId)
  ]);
  const freeThrowAvailable = !usedFreeThrow;

  return {
    effectiveCostStars: freeThrowAvailable ? 0 : settings.costStars,
    freeThrowAvailable,
    latestThrowAt: latestThrow?.createdAt.toISOString() ?? null,
    remainingCooldownSeconds: remainingSheepThrowCooldownSeconds(latestThrow?.createdAt, settings.cooldownSeconds)
  };
}

type SheepThrowRecipient = { targetUserId?: string | null; targetMessageId?: string | null };

async function createSheepThrowGroup(
  roomId: string,
  throwerId: string,
  recipients: SheepThrowRecipient[],
  spriteId?: string | null
) {
  await pruneExpiredSheepThrows();
  const settings = await getSheepThrowSettings();
  const sprite = getSheepThrowSprite(settings, spriteId);

  if (!settings.enabled) {
    throw new Error("Sheep throws are currently disabled.");
  }

  if (spriteId?.trim() && sprite.id !== spriteId.trim()) {
    throw new Error("Choose an available throwable.");
  }

  const throwContext = await assertUserCanThrowSheep(throwerId, roomId);
  const result = await prisma.$transaction(async (tx) => {
    // Serialize single and group throws before checking cooldown, free entitlement, or wallet.
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${throwerId} FOR UPDATE`;
    const latestThrow = await tx.chatSheepThrow.findFirst({
      where: { throwerId },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true }
    });
    const remainingSeconds = remainingSheepThrowCooldownSeconds(latestThrow?.createdAt, settings.cooldownSeconds);

    if (remainingSeconds > 0) {
      throw new Error(`Sheep throw cooldown is active. Wait ${remainingSeconds} more second${remainingSeconds === 1 ? "" : "s"}.`);
    }

    // Every target must still be active before any debit or delivery is created.
    const targets = await Promise.all(recipients.map((recipient) =>
      resolveTarget(roomId, throwerId, recipient.targetMessageId, recipient.targetUserId, tx)
    ));
    const activeStreamSession = await tx.streamSession.findFirst({
      where: { endedAt: null },
      orderBy: { startedAt: "desc" },
      select: { id: true, startedAt: true }
    });
    const priorStreamThrowCount = activeStreamSession
      ? await tx.chatSheepThrow.count({
          where: { createdAt: { gte: activeStreamSession.startedAt }, throwerId }
        })
      : 1;
    const freeThrowApplied = Boolean(activeStreamSession && priorStreamThrowCount === 0);
    const costStars = sheepThrowGroupCost(targets.length, settings.costStars, freeThrowApplied);
    const wallet = await tx.starWallet.upsert({
      where: { userId: throwerId },
      update: {},
      create: { balance: 0, userId: throwerId }
    });

    if (wallet.balance < costStars) {
      throw new Error(`You need ${costStars.toLocaleString("en-GB")} stars for all ${targets.length} recipient${targets.length === 1 ? "" : "s"}.`);
    }

    if (costStars > 0) {
      const updatedWallet = await tx.starWallet.updateMany({
        where: { id: wallet.id, balance: { gte: costStars } },
        data: { balance: { decrement: costStars } }
      });

      if (updatedWallet.count !== 1) {
        throw new Error(`You need ${costStars.toLocaleString("en-GB")} stars for this throw.`);
      }
    }

    const throws = [];

    for (const target of targets) {
      const toastMessage = await tx.chatMessage.create({
        data: {
          body: formatSheepThrowToast(throwContext.throwerDisplayName, target.targetDisplayName, sprite.label),
          kind: "sheep",
          mediaAlt: sprite.label,
          mediaSource: "throw-sprite",
          mediaSourceId: sprite.id,
          roomId,
          userId: throwerId
        }
      });
      const sheepThrow = await tx.chatSheepThrow.create({
        data: {
          roomId,
          spriteId: sprite.id,
          throwerId,
          targetDisplayName: target.targetDisplayName,
          targetMessageId: target.targetMessageId,
          targetUserId: target.targetUserId
        }
      });
      throws.push({ sheepThrow, target, toastMessage });
    }

    const finalWallet = await tx.starWallet.findUniqueOrThrow({ where: { id: wallet.id }, select: { balance: true } });
    return {
      balance: finalWallet.balance,
      costStars,
      freeThrowApplied,
      throws
    };
  }, { maxWait: 10_000, timeout: 20_000 });

  // A failed notification or audit write must not turn a committed paid throw into a retry.
  const followUps = await Promise.allSettled([
    ...result.throws.map(async ({ sheepThrow, target, toastMessage }, index) => {
      await writeAuditLog({
        actorId: throwerId,
        action: "chat.sheep_throw.create",
        target: `chat-sheep-throw:${sheepThrow.id}`,
        severity: "info",
        metadata: {
          roomSlug: throwContext.room.slug,
          costStars: result.freeThrowApplied && index === 0 ? 0 : settings.costStars,
          freeThrowApplied: result.freeThrowApplied && index === 0,
          groupSize: result.throws.length,
          spriteId: sprite.id,
          spriteLabel: sprite.label,
          toastMessageId: toastMessage.id,
          targetUserId: target.targetUserId
        }
      });
    }),
    ...result.throws.map(({ sheepThrow, target, toastMessage }) =>
      queueChatSheepThrowNotification({
        messageId: toastMessage.id,
        roomSlug: throwContext.room.slug,
        sheepThrowId: sheepThrow.id,
        spriteLabel: sprite.label,
        targetUserId: target.targetUserId,
        throwerDisplayName: throwContext.throwerDisplayName,
        throwerUserId: throwerId
      })
    ),
    publishChatRoomChanged(roomId, result.throws.at(-1)?.toastMessage.id)
  ]);

  for (const followUp of followUps) {
    if (followUp.status === "rejected") {
      console.error("Sheep throw follow-up failed", followUp.reason instanceof Error ? followUp.reason.message : "Unknown error");
    }
  }

  return { ...result, cooldownSeconds: settings.cooldownSeconds };
}

export async function createChatSheepThrow(
  roomId: string,
  throwerId: string,
  targetMessageId?: string | null,
  spriteId?: string | null,
  targetUserId?: string | null
) {
  const result = await createSheepThrowGroup(roomId, throwerId, [{ targetMessageId, targetUserId }], spriteId);
  return result.throws[0].sheepThrow;
}

export async function createChatSheepThrowBatch(
  roomId: string,
  throwerId: string,
  targetUserIds: unknown,
  spriteId?: string | null
) {
  const recipientIds = normalizeSheepThrowRecipients(targetUserIds, throwerId);
  return createSheepThrowGroup(roomId, throwerId, recipientIds.map((targetUserId) => ({ targetUserId })), spriteId);
}

export async function getChatSheepThrowOverlayData(targetUserId?: string | null): Promise<ChatSheepThrowOverlayData> {
  await pruneExpiredSheepThrows();

  const settings = await getSheepThrowSettings();

  if (!settings.enabled || !targetUserId) {
    return {
      settings,
      recentThrows: []
    };
  }

  const deliveryEventLimit = Math.max(sheepThrowDeliveryMinimumEvents, settings.maxRecentEvents);
  const recentWindowMs = Math.max(sheepThrowDeliveryMinimumMs, settings.overlayDurationMs * deliveryEventLimit);
  const throws = await prisma.chatSheepThrow.findMany({
    where: {
      createdAt: {
        gte: new Date(Date.now() - recentWindowMs)
      },
      targetUserId
    },
    orderBy: {
      createdAt: "desc"
    },
    take: deliveryEventLimit
  });
  const userIds = [...new Set(throws.flatMap((sheepThrow) => [sheepThrow.throwerId, sheepThrow.targetUserId]).filter(Boolean) as string[])];
  const users = userIds.length
    ? await prisma.user.findMany({
        where: {
          id: {
            in: userIds
          }
        },
        select: {
          displayName: true,
          id: true
        }
      })
    : [];
  const displayNameByUserId = new Map(users.map((user) => [user.id, user.displayName]));

  return {
    settings,
    recentThrows: throws
      .reverse()
      .map((sheepThrow) => ({
        id: sheepThrow.id,
        createdAt: sheepThrow.createdAt.toISOString(),
        sprite: getSheepThrowSprite(settings, sheepThrow.spriteId),
        throwerDisplayName: displayNameByUserId.get(sheepThrow.throwerId) ?? "Someone",
        targetDisplayName:
          sheepThrow.targetDisplayName ?? (sheepThrow.targetUserId ? displayNameByUserId.get(sheepThrow.targetUserId) ?? "Someone" : null)
      }))
  };
}

export { defaultSheepThrowSettings };
