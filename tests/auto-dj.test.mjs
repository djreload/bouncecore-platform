import assert from "node:assert/strict";
import test from "node:test";
import {
  appendAutoDjItem,
  autoDjContainerPath,
  autoDjLiveRecordingLimit,
  defaultAutoDjSettings,
  moveAutoDjItem,
  normalizeAutoDjSettings,
  selectNextAutoDjItem
} from "../src/lib/stream/auto-dj.ts";

function item(id, source, createdAt, enabled = true) {
  return {
    id,
    title: id,
    fileUrl: `/uploads/auto-dj/${source === "live" ? "live" : "uploads"}/${id}.mp4`,
    source,
    enabled,
    createdAt,
    sortOrder: 0
  };
}

test("Auto DJ rotates only the oldest live recording", () => {
  let settings = {
    ...defaultAutoDjSettings,
    enabled: true,
    recordLiveSets: true
  };

  settings = appendAutoDjItem(settings, item("manual-one", "upload", "2026-01-01T00:00:00.000Z")).settings;
  settings = appendAutoDjItem(settings, item("manual-two", "upload", "2026-01-02T00:00:00.000Z")).settings;

  let lastRotation = [];

  for (let index = 1; index <= autoDjLiveRecordingLimit + 1; index += 1) {
    const result = appendAutoDjItem(
      settings,
      item(`live-${index}`, "live", `2026-02-${String(index).padStart(2, "0")}T00:00:00.000Z`)
    );
    settings = result.settings;
    lastRotation = result.rotated;
  }

  assert.deepEqual(lastRotation.map((entry) => entry.id), ["live-1"]);
  assert.deepEqual(
    settings.items.filter((entry) => entry.source === "upload").map((entry) => entry.id),
    ["manual-one", "manual-two"]
  );
  assert.equal(settings.items.filter((entry) => entry.source === "live").length, autoDjLiveRecordingLimit);
});

test("Auto DJ advances round-robin and skips disabled entries", () => {
  const settings = normalizeAutoDjSettings({
    enabled: true,
    recordLiveSets: false,
    currentItemId: null,
    items: [
      item("first", "upload", "2026-01-01T00:00:00.000Z"),
      item("disabled", "upload", "2026-01-02T00:00:00.000Z", false),
      item("third", "upload", "2026-01-03T00:00:00.000Z")
    ]
  });
  const first = selectNextAutoDjItem(settings);
  const second = selectNextAutoDjItem(first.settings);
  const wrapped = selectNextAutoDjItem(second.settings);

  assert.equal(first.item?.id, "first");
  assert.equal(second.item?.id, "third");
  assert.equal(wrapped.item?.id, "first");
  const moved = moveAutoDjItem(settings, "first", "down");
  assert.deepEqual(moved.items.map((entry) => entry.id), ["disabled", "first", "third"]);
  assert.deepEqual(moveAutoDjItem(moved, "first", "up"), settings);
});

test("Auto DJ maps only managed playlist files into the media container", () => {
  assert.equal(autoDjContainerPath("/uploads/auto-dj/uploads/set.mp4"), "/media/auto-dj/uploads/set.mp4");
  assert.equal(autoDjContainerPath("/uploads/other/set.mp4"), null);
  assert.equal(autoDjContainerPath("/uploads/auto-dj/uploads/../set.mp4"), null);
  assert.equal(autoDjContainerPath("/uploads/auto-dj/uploads/%2e%2e%2fset.mp4"), null);
});
