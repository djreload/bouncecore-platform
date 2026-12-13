export type AdminUploadKind =
  | "auto-dj-video"
  | "branding-favicon"
  | "branding-logo"
  | "branding-og-image"
  | "chat-emoji"
  | "chat-sticker"
  | "mobile-apk"
  | "product-image"
  | "stream-offline-image"
  | "track-artwork"
  | "track-download"
  | "track-preview"
  | "throw-sound";

async function uploadAutoDjVideo(file: File, progress?: (percent: number) => void) {
  const chunkSize = 16 * 1024 * 1024;
  const params = new URLSearchParams({ kind: "auto-dj-video", filename: file.name, total: String(file.size) });

  for (let offset = 0; offset < file.size; offset += chunkSize) {
    const end = Math.min(file.size, offset + chunkSize);
    params.set("offset", String(offset));
    const response = await fetch(`/api/admin/uploads?${params}`, {
      body: file.slice(offset, end, file.type || "application/octet-stream"),
      method: "POST"
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(typeof result.error === "string" ? result.error : "Video upload failed.");
    }
    progress?.(Math.floor((end / file.size) * 100));
    if (end === file.size && typeof result.url === "string") {
      return result.url as string;
    }
    if (typeof result.uploadId !== "string") {
      throw new Error("Incomplete Auto DJ upload.");
    }
    params.set("uploadId", result.uploadId);
  }
  throw new Error("Choose an MP4 video to upload.");
}

export async function uploadAdminMedia(kind: AdminUploadKind, file: File, progress?: (percent: number) => void) {
  if (kind === "auto-dj-video") return uploadAutoDjVideo(file, progress);

  const uploadData = new FormData();
  uploadData.set("kind", kind);
  uploadData.set("file", file);

  const response = await fetch("/api/admin/uploads", {
    body: uploadData,
    method: "POST"
  });
  const result = (await response.json().catch(() => ({}))) as { error?: unknown; url?: unknown };

  if (!response.ok || typeof result.url !== "string") {
    throw new Error(typeof result.error === "string" ? result.error : "Upload failed.");
  }

  return result.url;
}
