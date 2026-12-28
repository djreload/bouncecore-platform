import assert from "node:assert/strict";
import test from "node:test";
import { hasTranscoderPathPlaceholder, resolveTranscoderSourceUrlTemplate, transcoderSourceResponse } from "../src/lib/stream/transcoder-source.ts";

test("The recording identity follows the primary source, never the waiting DJ", () => {
  const template = "rtmp://gateway/{path}";
  const first = { ingestPath: "live/primary", streamKeyFingerprint: "1111222233334444", startedAt: "2026-01-01T00:00:00Z" };
  const second = { ingestPath: "live/secondary", streamKeyFingerprint: "aaaabbbbccccdddd", startedAt: "2026-01-01T00:01:00Z" };
  assert.equal(transcoderSourceResponse(template, [first, second], null, true), "rtmp://gateway/live/primary\n1111222233334444\n1767225600\n");
  assert.equal(transcoderSourceResponse(template, [second], null, true), "rtmp://gateway/live/secondary\naaaabbbbccccdddd\n1767225660\n");
  const plain = "rtmp://gateway/live/primary\n";
  assert.equal(transcoderSourceResponse(template, [first, second], null, false), plain);
  assert.equal(transcoderSourceResponse(template, [{ ...first, streamKeyFingerprint: null }, second], null, true), plain);
  assert.equal(transcoderSourceResponse(template, [first, { ...second, ingestPath: first.ingestPath }], null, true), plain);
  assert.equal(transcoderSourceResponse(template, [], first.ingestPath, true), plain);
  assert.equal(transcoderSourceResponse("rtmp://gateway/static", [first], null, true), "rtmp://gateway/static\n");
  assert.equal(transcoderSourceResponse("rtmp://gateway/{pathRaw}", [{ ...first, ingestPath: "line\nbreak" }], null, true), null);
});

test("resolveTranscoderSourceUrlTemplate inserts encoded stream paths", () => {
  assert.equal(
    resolveTranscoderSourceUrlTemplate("rtmp://media-gateway:1935/{path}", "live/bc_live_a b"),
    "rtmp://media-gateway:1935/live/bc_live_a%20b"
  );
});

test("resolveTranscoderSourceUrlTemplate leaves static source URLs usable", () => {
  assert.equal(resolveTranscoderSourceUrlTemplate("rtmp://media-gateway:1935/live", "live/bc_live_key"), "rtmp://media-gateway:1935/live");
});

test("hasTranscoderPathPlaceholder detects encoded and raw path placeholders", () => {
  assert.equal(hasTranscoderPathPlaceholder("rtmp://media-gateway:1935/{streamPath}"), true);
  assert.equal(hasTranscoderPathPlaceholder("rtmp://media-gateway:1935/{pathRaw}"), true);
  assert.equal(hasTranscoderPathPlaceholder("rtmp://media-gateway:1935/live"), false);
});
