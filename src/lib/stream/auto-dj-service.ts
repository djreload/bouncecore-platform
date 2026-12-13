import { randomUUID } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { Prisma } from "@prisma/client";
import { writeAuditLog } from "@/lib/auth/audit";
import { prisma } from "@/lib/db/prisma";
import { managedUploadDiskPath } from "@/lib/media/upload-cleanup-core";
import { deleteManagedUploadIfUnreferenced } from "@/lib/media/upload-cleanup-service";
import {
  appendAutoDjItem,
  autoDjContainerPath,
  moveAutoDjItem,
  normalizeAutoDjFileUrl,
  normalizeAutoDjSettings,
  selectNextAutoDjItem,
  type AutoDjItem,
  type AutoDjSettings
} from "@/lib/stream/auto-dj";

const autoDjSettingsKey = "stream.auto_dj";
const autoDjSettingsDescription = "Automatic offline playout, uploaded videos, and the five most recent live-set recordings.";

// The playlist and its cursor share one JSON record. Serialise admin edits,
// recording completion and worker advances, including the first insert.
async function editPlaylist<T>(edit: (current: AutoDjSettings) => { settings: AutoDjSettings; result: T }) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${autoDjSettingsKey}))`;
    const row = await tx.appSetting.findUnique({ where: { key: autoDjSettingsKey }, select: { value: true } });
    const current = normalizeAutoDjSettings(row?.value);
    const { settings, result } = edit(current);
    if (settings !== current) {
      const value = settings as unknown as Prisma.InputJsonValue;
      await tx.appSetting.upsert({
        where: { key: autoDjSettingsKey },
        update: { value },
        create: { key: autoDjSettingsKey, description: autoDjSettingsDescription, value }
      });
    }
    return result;
  });
}

async function assertStoredAutoDjFile(fileUrl: string, source: AutoDjItem["source"]) {
  const normalized = normalizeAutoDjFileUrl(fileUrl, source);
  const diskPath = normalized ? managedUploadDiskPath(normalized) : null;

  if (!normalized || !diskPath) {
    throw new Error("Invalid Auto DJ video path.");
  }

  const file = await stat(diskPath).catch(() => null);

  if (!file?.isFile() || file.size === 0) {
    throw new Error("The Auto DJ video file is missing or empty.");
  }

  return normalized;
}

function cleanTitle(value: string, fallback: string) {
  return value.trim().replace(/\s+/g, " ").slice(0, 120) || fallback;
}

function liveRecordingTitle(startedAt: Date) {
  const label = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/London"
  }).format(startedAt);

  return `Live set – ${label}`;
}

export async function getAutoDjSettings() {
  const setting = await prisma.appSetting.findUnique({
    where: {
      key: autoDjSettingsKey
    },
    select: {
      value: true
    }
  });

  return normalizeAutoDjSettings(setting?.value);
}

export function configuredAutoDjPlaybackUrl() {
  return (
    process.env.AUTO_DJ_PUBLIC_PLAYBACK_URL?.trim() ||
    process.env.TRANSCODER_HLS_PUBLIC_URL?.trim() ||
    process.env.PUBLIC_PLAYBACK_URL?.trim() ||
    process.env.STREAM_CORE_PUBLIC_PLAYBACK_URL?.trim() ||
    null
  );
}

export async function getAutoDjPublicState() {
  const settings = await getAutoDjSettings();
  const item = settings.enabled && settings.items.find((entry) => entry.enabled && entry.id === settings.currentItemId);
  const marker = managedUploadDiskPath("/uploads/auto-dj/.on-air");
  let active = false;
  if (item && marker) {
    const info = await stat(marker).catch(() => null);
    if (info && Date.now() - info.mtimeMs < 12_000) {
      const playing = await readFile(marker, "utf8").catch(() => "");
      active = playing.trim() === autoDjContainerPath(item.fileUrl);
    }
  }
  return { active, playbackUrl: configuredAutoDjPlaybackUrl(), settings: active ? settings : { ...settings, currentItemId: null } };
}

export async function updateAutoDjOptions(
  input: {
    enabled: boolean;
    recordLiveSets: boolean;
  },
  actorId: string
) {
  const settings = await editPlaylist((current) => {
    const next = { ...current, ...input, currentItemId: input.enabled ? current.currentItemId : null };
    return { settings: next, result: next };
  });

  await writeAuditLog({
    actorId,
    action: "stream.auto_dj.options.update",
    target: "stream:auto-dj",
    severity: "info",
    metadata: {
      enabled: settings.enabled,
      recordLiveSets: settings.recordLiveSets
    }
  });

  return settings;
}

export async function addAutoDjUpload(input: { fileUrl: string; title: string }, actorId: string) {
  const fileUrl = await assertStoredAutoDjFile(input.fileUrl, "upload");
  const added: AutoDjItem = {
    id: randomUUID(),
    title: cleanTitle(input.title, "Auto DJ video"),
    fileUrl,
    source: "upload",
    enabled: true,
    createdAt: new Date().toISOString(),
    sortOrder: 0
  };
  const settings = await editPlaylist((current) => {
    if (current.items.some((entry) => entry.fileUrl === fileUrl)) return { settings: current, result: current };
    const next = appendAutoDjItem(current, added).settings;
    return { settings: next, result: next };
  });
  await writeAuditLog({
    actorId,
    action: "stream.auto_dj.video.add",
    target: `stream:auto-dj:${added.id}`,
    severity: "info",
    metadata: {
      fileUrl,
      title: added.title
    }
  });

  return settings;
}

export async function updateAutoDjItem(
  itemId: string,
  action: "delete" | "disable" | "enable" | "move-down" | "move-up",
  actorId: string
) {
  const { item, settings } = await editPlaylist((current) => {
    const item = current.items.find((entry) => entry.id === itemId);

    if (!item) {
      throw new Error("Auto DJ playlist item not found.");
    }

    let settings = current;

    if (action === "delete") {
      settings = {
        ...current,
        currentItemId: current.currentItemId === itemId ? null : current.currentItemId,
        items: current.items.filter((entry) => entry.id !== itemId).map((entry, sortOrder) => ({ ...entry, sortOrder }))
      };
    } else if (action === "move-down" || action === "move-up") {
      settings = moveAutoDjItem(current, itemId, action === "move-up" ? "up" : "down");
    } else {
      settings = {
        ...current,
        currentItemId: action === "disable" && current.currentItemId === itemId ? null : current.currentItemId,
        items: current.items.map((entry) =>
          entry.id === itemId
            ? {
                ...entry,
                enabled: action === "enable"
              }
            : entry
        )
      };
    }
    return { settings, result: { item, settings } };
  });

  if (action === "delete") {
    await deleteManagedUploadIfUnreferenced(item.fileUrl);
  }

  await writeAuditLog({
    actorId,
    action: `stream.auto_dj.item.${action}`,
    target: `stream:auto-dj:${item.id}`,
    severity: action === "delete" ? "warning" : "info",
    metadata: {
      fileUrl: item.fileUrl,
      source: item.source,
      title: item.title
    }
  });

  return settings;
}

export async function nextAutoDjPlaybackItem() {
  const current = await getAutoDjSettings();
  if (!current.enabled || !current.items.some((entry) => entry.enabled)) return null;
  const item = await editPlaylist((latest) => {
    const selection = selectNextAutoDjItem(latest);
    return { settings: selection.settings, result: selection.item };
  });
  if (!item) return null;
  const containerPath = autoDjContainerPath(item.fileUrl);
  return containerPath ? { ...item, containerPath } : null;
}

export async function autoDjRecordingEnabled() {
  return (await getAutoDjSettings()).recordLiveSets;
}

export async function registerAutoDjLiveRecording(fileUrlValue: string, startedAtValue: Date) {
  const fileUrl = await assertStoredAutoDjFile(fileUrlValue, "live");
  const startedAt = Number.isFinite(startedAtValue.getTime()) ? startedAtValue : new Date();
  const added: AutoDjItem = {
    id: randomUUID(),
    title: liveRecordingTitle(startedAt),
    fileUrl,
    source: "live",
    enabled: true,
    createdAt: new Date().toISOString(),
    sortOrder: 0
  };
  const update = await editPlaylist<{ rotated: AutoDjItem[]; settings: AutoDjSettings; duplicate: boolean } | null>((current) => {
    if (current.items.some((item) => item.fileUrl === fileUrl)) {
      return { settings: current, result: { settings: current, rotated: [], duplicate: true } };
    }
    if (!current.recordLiveSets) return { settings: current, result: null };
    const next = appendAutoDjItem(current, added);
    return { settings: next.settings, result: { ...next, duplicate: false } };
  });
  if (!update) {
    await deleteManagedUploadIfUnreferenced(fileUrl);
    return null;
  }
  const { rotated, settings, duplicate } = update;
  if (duplicate) return settings;
  await Promise.all(rotated.map((item) => deleteManagedUploadIfUnreferenced(item.fileUrl)));
  await writeAuditLog({
    action: "stream.auto_dj.recording.add",
    target: `stream:auto-dj:${added.id}`,
    severity: "info",
    metadata: {
      fileUrl,
      rotatedRecordingIds: rotated.map((item) => item.id),
      startedAt: startedAt.toISOString()
    }
  });

  return settings;
}
