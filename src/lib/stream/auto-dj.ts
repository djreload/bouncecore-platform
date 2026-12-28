export const autoDjLiveRecordingLimit = 5;

export type AutoDjItemSource = "live" | "upload";

export type AutoDjItem = {
  id: string;
  title: string;
  fileUrl: string;
  source: AutoDjItemSource;
  enabled: boolean;
  createdAt: string;
  sortOrder: number;
};

export type AutoDjSettings = {
  enabled: boolean;
  recordLiveSets: boolean;
  recordingUserIds: string[];
  currentItemId: string | null;
  items: AutoDjItem[];
};

export const defaultAutoDjSettings: AutoDjSettings = {
  enabled: false,
  recordLiveSets: false,
  recordingUserIds: [],
  currentItemId: null,
  items: []
};

function recordValue(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function stringValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function validDate(value: unknown) {
  const text = stringValue(value);

  return text && Number.isFinite(Date.parse(text)) ? new Date(text).toISOString() : null;
}

export function normalizeAutoDjFileUrl(value: unknown, source?: AutoDjItemSource) {
  const text = stringValue(value);
  const match = /^\/uploads\/auto-dj\/(live|uploads)\/[a-zA-Z0-9_-]+\.mp4$/.exec(text);

  if (!match) {
    return null;
  }

  const pathSource: AutoDjItemSource = match[1].toLowerCase() === "live" ? "live" : "upload";

  return !source || source === pathSource ? text : null;
}

function normalizeItem(value: unknown, index: number): AutoDjItem | null {
  const item = recordValue(value);

  if (!item) {
    return null;
  }

  const source: AutoDjItemSource = item.source === "live" ? "live" : "upload";
  const fileUrl = normalizeAutoDjFileUrl(item.fileUrl, source);
  const id = stringValue(item.id);
  const createdAt = validDate(item.createdAt);

  if (!id || !fileUrl || !createdAt) {
    return null;
  }

  const numericSortOrder = typeof item.sortOrder === "number" && Number.isFinite(item.sortOrder) ? item.sortOrder : index;

  return {
    id,
    title: stringValue(item.title).slice(0, 120) || (source === "live" ? "Live set replay" : "Auto DJ video"),
    fileUrl,
    source,
    enabled: item.enabled !== false,
    createdAt,
    sortOrder: numericSortOrder
  };
}

function orderedItems(items: AutoDjItem[]) {
  return [...items]
    .sort((left, right) => left.sortOrder - right.sortOrder || left.createdAt.localeCompare(right.createdAt))
    .map((item, sortOrder) => ({
      ...item,
      sortOrder
    }));
}

export function normalizeAutoDjSettings(value: unknown): AutoDjSettings {
  const settings = recordValue(value);
  const rawItems = Array.isArray(settings?.items) ? settings.items : [];
  const seenIds = new Set<string>();
  const items = orderedItems(
    rawItems
      .map(normalizeItem)
      .filter((item): item is AutoDjItem => Boolean(item))
      .filter((item) => {
        if (seenIds.has(item.id)) {
          return false;
        }

        seenIds.add(item.id);
        return true;
      })
  );
  const currentItemId = stringValue(settings?.currentItemId);
  const recordingUserIds = Array.isArray(settings?.recordingUserIds)
    ? [...new Set(settings.recordingUserIds.map(stringValue).filter(Boolean))]
    : [];

  return {
    enabled: settings?.enabled === true,
    recordLiveSets: settings?.recordLiveSets === true,
    recordingUserIds,
    currentItemId: items.some((item) => item.id === currentItemId) ? currentItemId : null,
    items
  };
}

export function canRecordAutoDjSet(settings: AutoDjSettings, userId: string | undefined) {
  return settings.recordLiveSets && Boolean(userId && settings.recordingUserIds.includes(userId));
}

export function autoDjRecordingName(displayName: string, startedAt: Date) {
  const name = displayName.trim().replace(/\s+/g, " ").slice(0, 80) || "DJ";
  const slug = name.normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "") || "DJ";
  const london = { timeZone: "Europe/London" };
  const date = new Intl.DateTimeFormat("en-GB", { ...london, dateStyle: "medium", timeStyle: "short" }).format(startedAt);
  const parts = new Intl.DateTimeFormat("en-GB", {
    ...london, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts(startedAt);
  const { year, month, day, hour, minute } = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return {
    title: `${name} – ${date}`,
    fileStem: `live-${slug}-${year}-${month}-${day}-${hour}${minute}`
  };
}

export function appendAutoDjItem(settingsValue: unknown, item: AutoDjItem) {
  const settings = normalizeAutoDjSettings(settingsValue);
  const normalizedItem = normalizeItem(item, settings.items.length);

  if (!normalizedItem) {
    throw new Error("Invalid Auto DJ playlist item.");
  }

  const withItem = orderedItems([
    ...settings.items.filter((existing) => existing.id !== normalizedItem.id),
    {
      ...normalizedItem,
      sortOrder: settings.items.length
    }
  ]);
  const liveRecordings = withItem
    .filter((entry) => entry.source === "live")
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  const rotated = liveRecordings.slice(autoDjLiveRecordingLimit);
  const rotatedIds = new Set(rotated.map((entry) => entry.id));
  const items = orderedItems(withItem.filter((entry) => !rotatedIds.has(entry.id)));

  return {
    rotated,
    settings: {
      ...settings,
      currentItemId: items.some((entry) => entry.id === settings.currentItemId) ? settings.currentItemId : null,
      items
    } satisfies AutoDjSettings
  };
}

export function selectNextAutoDjItem(settingsValue: unknown) {
  const settings = normalizeAutoDjSettings(settingsValue);
  const enabledItems = settings.items.filter((item) => item.enabled);

  if (!settings.enabled || !enabledItems.length) {
    return {
      item: null,
      settings: {
        ...settings,
        currentItemId: null
      } satisfies AutoDjSettings
    };
  }

  const currentIndex = enabledItems.findIndex((item) => item.id === settings.currentItemId);
  const item = enabledItems[(currentIndex + 1) % enabledItems.length];

  return {
    item,
    settings: {
      ...settings,
      currentItemId: item.id
    } satisfies AutoDjSettings
  };
}

export function moveAutoDjItem(settingsValue: unknown, itemId: string, direction: "down" | "up") {
  const settings = normalizeAutoDjSettings(settingsValue);
  const index = settings.items.findIndex((item) => item.id === itemId);
  const targetIndex = direction === "up" ? index - 1 : index + 1;

  if (index < 0 || targetIndex < 0 || targetIndex >= settings.items.length) {
    return settings;
  }

  const items = [...settings.items];
  [items[index], items[targetIndex]] = [items[targetIndex], items[index]];

  return {
    ...settings,
    items: items.map((item, sortOrder) => ({ ...item, sortOrder }))
  };
}

export function autoDjContainerPath(fileUrl: string) {
  const normalized = normalizeAutoDjFileUrl(fileUrl);

  return normalized ? `/media/${normalized.slice("/uploads/".length)}` : null;
}

export function hasAutoDjPlayback(settingsValue: unknown) {
  const settings = normalizeAutoDjSettings(settingsValue);

  return settings.enabled && settings.items.some((item) => item.enabled);
}
