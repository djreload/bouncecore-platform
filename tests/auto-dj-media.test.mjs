import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { saveAutoDjVideoStream } from "../src/lib/media/auto-dj-media.ts";

const tinyMp4 = Buffer.from("000000186674797069736f6d0000020069736f6d6d703431", "hex");

function saveVideo(file, uploadDirectory, options = {}) {
  return saveAutoDjVideoStream(
    {
      contentLength: file.size,
      contentType: file.type,
      filename: file.name,
      stream: file.stream(),
      actorId: "admin",
      uploadId: null,
      offset: 0,
      total: file.size,
      ...options
    },
    uploadDirectory
  );
}

test("Auto DJ validates and streams MP4 uploads into its managed upload directory", async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "bouncecore-auto-dj-"));

  try {
    const file = new File([tinyMp4], "set.mp4", { type: "video/mp4" });
    const { url: uploadPath } = await saveVideo(file, tempDir);

    assert.match(uploadPath, /^\/uploads\/auto-dj\/uploads\/.+\.mp4$/);
    assert.equal(existsSync(path.join(tempDir, path.basename(uploadPath))), true);
    const invalidFile = new File([Buffer.from("not an mp4")], "invalid.mp4", { type: "video/mp4" });
    await assert.rejects(() => saveVideo(invalidFile, tempDir), /not a valid MP4/);
    const part = await saveVideo(file, tempDir, { total: file.size * 2 });
    assert.equal(part.url, undefined);
    const next = { uploadId: part.uploadId, offset: file.size, total: file.size * 2 };
    await assert.rejects(() => saveVideo(file, tempDir, { ...next, actorId: "other" }));
    await assert.rejects(() => saveVideo(file, tempDir, { ...next, offset: 1 }), /out of sequence/);
    const completed = await saveVideo(file, tempDir, next);
    assert.deepEqual(await readFile(path.join(tempDir, path.basename(completed.url))), Buffer.concat([tinyMp4, tinyMp4]));
    await assert.rejects(() => saveVideo(file, tempDir, next));
  } finally {
    await rm(tempDir, { force: true, maxRetries: 5, recursive: true, retryDelay: 50 });
  }
});
