import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { shouldParkLiveVideoForNavigation } from "../src/components/live/live-video-navigation.ts";

const click = { button: 0, defaultPrevented: false, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false };
const currentHref = "https://bouncecore.example.com/live";
const link = (href, target = "", download = false) => ({ href, target, hasAttribute: (name) => name === "download" && download });

test("only a confirmed same-tab navigation away from live parks the persistent video", () => {
  assert.equal(shouldParkLiveVideoForNavigation(click, link("/account/messages?user=friend"), currentHref), true);
  assert.equal(shouldParkLiveVideoForNavigation(click, link("/music"), currentHref), true);
  for (const href of ["/live", "/live#chat", "/live?chat=open", "/live/main", "https://external.example.com/"]) {
    assert.equal(shouldParkLiveVideoForNavigation(click, link(href), currentHref), false, href);
  }
});

test("downloads, new tabs, modified clicks, and cancelled actions leave video visible", () => {
  assert.equal(shouldParkLiveVideoForNavigation(click, link("/account", "_blank"), currentHref), false);
  assert.equal(shouldParkLiveVideoForNavigation(click, link("/file.zip", "", true), currentHref), false);
  for (const overrides of [{ button: 1 }, { button: 2 }, { defaultPrevented: true }, { ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }]) {
    assert.equal(shouldParkLiveVideoForNavigation({ ...click, ...overrides }, link("/account"), currentHref), false);
  }
});

test("scroll gestures over menu links never park the livestream", () => {
  const player = readFileSync(new URL("../src/components/live/persistent-live-audio.tsx", import.meta.url), "utf8");
  assert.match(player, /addEventListener\("click", parkBeforeNavigation, \{ capture: true \}\)/);
  assert.match(player, /removeEventListener\("click", parkBeforeNavigation, \{ capture: true \}\)/);
  assert.doesNotMatch(player, /addEventListener\("pointerdown", parkBeforeNavigation/);
});
