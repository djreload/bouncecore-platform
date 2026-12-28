import assert from "node:assert/strict";
import test from "node:test";
import {
  appendAutoDjItem,
  autoDjContainerPath,
  autoDjLiveRecordingLimit,
  autoDjRecordingName,
  canRecordAutoDjSet,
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

test("Auto DJ only records selected accounts and skips legacy or unidentified sources", () => {
  const previous = normalizeAutoDjSettings({ recordLiveSets: true });
  assert.equal(canRecordAutoDjSet(previous, "new-dj"), false);
  const settings = normalizeAutoDjSettings({
    recordLiveSets: true,
    recordingUserIds: ["dj-a", "dj-a", null, "", "dj-b", 4]
  });
  assert.deepEqual(settings.recordingUserIds, ["dj-a", "dj-b"]);
  assert.equal(canRecordAutoDjSet(settings, "dj-a"), true);
  assert.equal(canRecordAutoDjSet(settings, "dj-c"), false);
  assert.equal(canRecordAutoDjSet(settings, undefined), false);
  assert.equal(canRecordAutoDjSet({ ...settings, recordLiveSets: false }, "dj-a"), false);
  const added = appendAutoDjItem(settings, item("set", "live", "2026-01-15T19:00:00Z")).settings;
  assert.deepEqual(selectNextAutoDjItem(added).settings.recordingUserIds, settings.recordingUserIds);
});

test("Recording names use UK start time across midnight and keep paths safe", () => {
  const summer = autoDjRecordingName("DJ Été / B2B", new Date("2026-06-20T23:30:00Z"));
  assert.match(summer.title, /DJ Été \/ B2B.*21 Jun 2026.*00:30/);
  assert.equal(summer.fileStem, "live-DJ-Ete-B2B-2026-06-21-0030");
  const winter = autoDjRecordingName("../../DJ\nExample", new Date("2026-12-01T18:01:00Z"));
  assert.equal(winter.fileStem, "live-DJ-Example-2026-12-01-1801");
  const url = `/uploads/auto-dj/live/${winter.fileStem}-unique.mp4`;
  assert.equal(autoDjContainerPath(url), `/media/auto-dj/live/${winter.fileStem}-unique.mp4`);
});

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
