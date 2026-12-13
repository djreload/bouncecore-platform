export const restreamProviders = ["custom", "youtube", "facebook"] as const;
export const restreamTargetSlots = ["primary", "secondary"] as const;

export type RestreamProvider = (typeof restreamProviders)[number];
export type RestreamTargetSlot = (typeof restreamTargetSlots)[number];

export type RestreamSettings = {
  broadcastDescription: string;
  broadcastTitle: string;
  enabled: boolean;
  facebookPageId: string;
  label: string;
  provider: RestreamProvider;
  serverUrl: string;
  streamKey: string;
};

export type AdminRestreamSettings = Omit<RestreamSettings, "streamKey"> & {
  streamKeyConfigured: boolean;
  targetHost: string | null;
};

export type RestreamSettingsInput = {
  broadcastDescription?: string;
  broadcastTitle?: string;
  clearStreamKey?: boolean;
  enabled: boolean;
  facebookPageId?: string;
  label: string;
  provider: string;
  serverUrl: string;
  streamKey?: string;
};

export const defaultRestreamSettings: RestreamSettings = {
  broadcastDescription: "",
  broadcastTitle: "",
  enabled: false,
  facebookPageId: "",
  label: "",
  provider: "custom",
  serverUrl: "",
  streamKey: ""
};

export function restreamTargetSlotValue(value: unknown): RestreamTargetSlot {
  if (!restreamTargetSlots.includes(value as RestreamTargetSlot)) {
    throw new Error("Invalid restream destination.");
  }

  return value as RestreamTargetSlot;
}

export function restreamProviderForSlot(slot: RestreamTargetSlot): Extract<RestreamProvider, "youtube" | "facebook"> {
  return slot === "primary" ? "youtube" : "facebook";
}

function textValue(value: unknown, maxLength: number) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function providerValue(value: unknown): RestreamProvider {
  return restreamProviders.includes(value as RestreamProvider) ? (value as RestreamProvider) : "custom";
}

function boolValue(value: unknown) {
  return typeof value === "boolean" ? value : value === "true" || value === "on" || value === 1;
}

function targetUrl(settings: Pick<RestreamSettings, "serverUrl" | "streamKey">) {
  const serverUrl = settings.serverUrl.trim();
  const streamKey = settings.streamKey.trim();

  if (!serverUrl) {
    return null;
  }

  if (serverUrl.includes("{streamKey}")) {
    return streamKey ? serverUrl.replaceAll("{streamKey}", encodeURIComponent(streamKey)) : null;
  }

  if (streamKey) {
    return `${serverUrl.replace(/\/+$/, "")}/${encodeURIComponent(streamKey)}`;
  }

  return serverUrl;
}

function ipv4Parts(hostname: string) {
  const parts = hostname.split(".");

  if (parts.length !== 4) {
    return null;
  }

  const numbers = parts.map((part) => Number.parseInt(part, 10));

  return numbers.every((part) => Number.isInteger(part) && part >= 0 && part <= 255) ? numbers : null;
}

function hostIsBlocked(hostname: string) {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();

  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host === "host.docker.internal"
  ) {
    return true;
  }

  if (host.includes(":")) {
    return host === "::1" || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:");
  }

  const parts = ipv4Parts(host);

  if (!parts) {
    return false;
  }

  const [a, b, c] = parts;

  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 0 && c === 2) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

export function normalizeRestreamSettings(value: unknown): RestreamSettings {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return defaultRestreamSettings;
  }

  const candidate = value as Partial<Record<keyof RestreamSettings, unknown>>;

  return {
    broadcastDescription: textValue(candidate.broadcastDescription, 5000),
    broadcastTitle: textValue(candidate.broadcastTitle, 100),
    enabled: boolValue(candidate.enabled),
    facebookPageId: textValue(candidate.facebookPageId, 100),
    label: textValue(candidate.label, 80),
    provider: providerValue(candidate.provider),
    serverUrl: textValue(candidate.serverUrl, 400),
    streamKey: textValue(candidate.streamKey, 500)
  };
}

export function mergeRestreamSettingsInput(input: RestreamSettingsInput, existing = defaultRestreamSettings): RestreamSettings {
  return {
    broadcastDescription: textValue(input.broadcastDescription, 5000),
    broadcastTitle: textValue(input.broadcastTitle, 100),
    enabled: input.enabled,
    facebookPageId: textValue(input.facebookPageId, 100),
    label: textValue(input.label, 80),
    provider: providerValue(input.provider),
    serverUrl: textValue(input.serverUrl, 400),
    streamKey: input.clearStreamKey ? "" : textValue(input.streamKey, 500) || existing.streamKey
  };
}

export function buildRestreamTargetUrl(settings: RestreamSettings) {
  if (!settings.enabled) {
    return null;
  }

  const resolvedTargetUrl = targetUrl(settings);

  if (!resolvedTargetUrl) {
    return null;
  }

  const parsed = new URL(resolvedTargetUrl);

  if (parsed.protocol !== "rtmp:" && parsed.protocol !== "rtmps:") {
    throw new Error("Restream target must use RTMP or RTMPS.");
  }

  if (parsed.username || parsed.password) {
    throw new Error("Restream target must not include URL username or password credentials.");
  }

  if (hostIsBlocked(parsed.hostname)) {
    throw new Error("Restream target must use a public streaming host.");
  }

  return parsed.toString();
}

export function validateManualRestreamSettings(settings: RestreamSettings) {
  if (!settings.enabled) {
    return;
  }

  if (!settings.serverUrl.trim() || !settings.streamKey.trim()) {
    throw new Error("Enter a server URL and stream key before enabling this destination. Disable the destination before clearing its key.");
  }

  buildRestreamTargetUrl(settings);
}

export function toAdminRestreamSettings(settings: RestreamSettings): AdminRestreamSettings {
  let targetHost: string | null = null;

  try {
    const resolvedTargetUrl = targetUrl(settings);
    targetHost = resolvedTargetUrl ? new URL(resolvedTargetUrl).hostname : null;
  } catch {
    targetHost = null;
  }

  return {
    broadcastDescription: settings.broadcastDescription,
    broadcastTitle: settings.broadcastTitle,
    enabled: settings.enabled,
    facebookPageId: settings.facebookPageId,
    label: settings.label,
    provider: settings.provider,
    serverUrl: settings.serverUrl,
    streamKeyConfigured: Boolean(settings.streamKey),
    targetHost
  };
}
