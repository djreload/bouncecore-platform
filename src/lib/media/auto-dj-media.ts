import { mkdir, open, rename, unlink } from "node:fs/promises";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";

const autoDjUploadDirectory = path.join(process.cwd(), "public", "uploads", "auto-dj", "uploads");
const defaultMaxAutoDjVideoBytes = 8 * 1024 * 1024 * 1024;
const genericVideoTypes = ["", "application/octet-stream", "binary/octet-stream"];

function maxAutoDjVideoBytes() {
  const configured = Number(process.env.AUTO_DJ_MAX_UPLOAD_BYTES);

  return Number.isFinite(configured) && configured > 0 ? Math.floor(configured) : defaultMaxAutoDjVideoBytes;
}

function formatGigabytes(value: number) {
  return `${Math.round((value / (1024 * 1024 * 1024)) * 10) / 10}GB`;
}

function hasMp4Signature(buffer: Buffer) {
  return buffer.length >= 12 && buffer.subarray(4, 8).toString("ascii") === "ftyp";
}

export async function saveAutoDjVideoStream(input: {
  actorId: string;
  uploadId: string | null;
  offset: number;
  total: number;
  contentLength: number;
  contentType: string;
  filename: string;
  stream: ReadableStream<Uint8Array>;
}, uploadDirectory = autoDjUploadDirectory) {
  const { contentLength, contentType: rawContentType, filename, stream, offset, total } = input;
  const maxBytes = maxAutoDjVideoBytes();

  if (![total, offset, contentLength].every(Number.isSafeInteger) || offset < 0 || contentLength <= 0 ||
      contentLength > 16 * 1024 * 1024 || offset + contentLength > total ||
      (offset === 0 ? input.uploadId !== null : !input.uploadId)) {
    throw new Error("Invalid Auto DJ upload range.");
  }

  if (total > maxBytes) {
    throw new Error(`Auto DJ video is too large. Maximum ${formatGigabytes(maxBytes)}.`);
  }

  if (path.extname(filename).toLowerCase() !== ".mp4") {
    throw new Error("Auto DJ videos must use the .mp4 file extension.");
  }

  const contentType = rawContentType.trim().toLowerCase();

  if (contentType !== "video/mp4" && !genericVideoTypes.includes(contentType)) {
    throw new Error("Auto DJ videos must be MP4 files.");
  }

  const uploadId = input.uploadId ?? randomUUID();
  const key = createHash("sha256").update(JSON.stringify([input.actorId, uploadId, total, filename])).digest("hex");
  const diskPath = path.join(uploadDirectory, `.${key}.part`);
  let bytesWritten = 0;
  let header = Buffer.alloc(0);
  const validator = new Transform({
    transform(chunk, _encoding, callback) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytesWritten += buffer.length;

      if (bytesWritten > contentLength) {
        callback(new Error("Video upload exceeded its declared size."));
        return;
      }

      if (header.length < 64) {
        header = Buffer.concat([header, buffer.subarray(0, 64 - header.length)]);
      }

      callback(null, buffer);
    },
    flush(callback) {
      if (bytesWritten !== contentLength) {
        callback(new Error("The video upload was interrupted."));
        return;
      }

      if (offset === 0 && !hasMp4Signature(header)) {
        callback(new Error("The selected file is not a valid MP4 container."));
        return;
      }

      callback();
    }
  });

  await mkdir(uploadDirectory, {
    recursive: true
  });

  const handle = await open(diskPath, offset === 0 ? "wx" : "r+");
  if ((await handle.stat()).size !== offset) {
    await handle.close();
    throw new Error("Video upload is out of sequence.");
  }

  try {
    await pipeline(
      Readable.fromWeb(stream as unknown as NodeReadableStream),
      validator,
      handle.createWriteStream({ start: offset })
    );
    if (offset + contentLength < total) return { uploadId };

    const storedFilename = `${new Date().toISOString().slice(0, 10)}-${randomUUID()}.mp4`;
    await rename(diskPath, path.join(uploadDirectory, storedFilename));
    return { url: `/uploads/auto-dj/uploads/${storedFilename}` };
  } catch (error) {
    await handle.close().catch(() => undefined);
    await unlink(diskPath).catch(() => undefined);
    throw error;
  }
}
