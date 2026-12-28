const pathPlaceholders = ["{path}", "{streamPath}", "{stream_path}"];
const rawPathPlaceholders = ["{pathRaw}", "{streamPathRaw}", "{rawStreamPath}"];

function replaceEvery(value: string, replacements: Record<string, string>) {
  return Object.entries(replacements).reduce((result, [token, replacement]) => result.split(token).join(replacement), value);
}

function encodeStreamPath(path: string) {
  return path
    .split("/")
    .map((segment) => segment.trim())
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

export function resolveTranscoderSourceUrlTemplate(template: string, streamPath: string) {
  const trimmedTemplate = template.trim();
  const normalizedPath = streamPath.trim().replace(/^\/+|\/+$/g, "") || "live";
  const encodedPath = encodeStreamPath(normalizedPath);

  return replaceEvery(trimmedTemplate, {
    "{path}": encodedPath,
    "{pathRaw}": normalizedPath,
    "{rawStreamPath}": normalizedPath,
    "{streamPath}": encodedPath,
    "{streamPathRaw}": normalizedPath,
    "{stream_path}": encodedPath
  });
}

export function hasTranscoderPathPlaceholder(template: string) {
  return [...pathPlaceholders, ...rawPathPlaceholders].some((placeholder) => template.includes(placeholder));
}

// Both the URL and recording identity must come from the same primary snapshot.
// Legacy workers and ambiguous sources receive the playback URL alone.
export function transcoderSourceResponse(
  template: string,
  ingests: { ingestPath: string; streamKeyFingerprint: string | null; startedAt: string }[],
  fallbackPath: string | null,
  includeIdentity: boolean
) {
  const primary = ingests[0];
  const url = resolveTranscoderSourceUrlTemplate(template, primary?.ingestPath || fallbackPath || "live");
  if (!url || /[\r\n]/.test(url)) return null;
  const fingerprint = primary?.streamKeyFingerprint;
  if (
    !includeIdentity || !primary?.ingestPath || !fingerprint || !/^[a-f0-9]{16}$/.test(fingerprint) ||
    !hasTranscoderPathPlaceholder(template) ||
    ingests.slice(1).some((ingest) => resolveTranscoderSourceUrlTemplate(template, ingest.ingestPath) === url)
  ) return `${url}\n`;
  const seconds = Math.floor(Date.parse(primary.startedAt) / 1000);
  if (!Number.isFinite(seconds) || seconds <= 0) return `${url}\n`;
  return `${url}\n${fingerprint}\n${seconds}\n`;
}
