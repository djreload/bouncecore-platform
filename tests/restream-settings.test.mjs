import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  buildRestreamTargetUrl,
  defaultRestreamSettings,
  mergeRestreamSettingsInput,
  restreamProviderForSlot,
  restreamTargetSlotValue,
  toAdminRestreamSettings,
  validateManualRestreamSettings
} from "../src/lib/stream/restream-settings.ts";

test("restream target slots accept only the two isolated outputs", () => {
  assert.equal(restreamTargetSlotValue("primary"), "primary");
  assert.equal(restreamTargetSlotValue("secondary"), "secondary");
  assert.throws(() => restreamTargetSlotValue("unexpected"), /Invalid restream destination/);
});

test("restream destinations have fixed public providers", () => {
  assert.equal(restreamProviderForSlot("primary"), "youtube");
  assert.equal(restreamProviderForSlot("secondary"), "facebook");
});

test("secondary restream storage and endpoint do not replace the legacy primary target", () => {
  const service = readFileSync(join(process.cwd(), "src/lib/stream/restream-settings-service.ts"), "utf8");
  const primaryRoute = readFileSync(join(process.cwd(), "src/app/internal/stream/restream-target/route.ts"), "utf8");
  const secondaryRoute = readFileSync(
    join(process.cwd(), "src/app/internal/stream/restream-target-secondary/route.ts"),
    "utf8"
  );

  assert.match(service, /primary: "stream\.restream_settings"/);
  assert.match(service, /secondary: "stream\.restream_settings\.secondary"/);
  assert.match(service, /provider: restreamProviderForSlot\(slot\)/);
  assert.match(primaryRoute, /getRestreamTargetUrl\(\)/);
  assert.match(secondaryRoute, /getRestreamTargetUrl\("secondary"\)/);
});

test("restream target appends stream keys to RTMPS server URLs", () => {
  assert.equal(
    buildRestreamTargetUrl({
      ...defaultRestreamSettings,
      enabled: true,
      serverUrl: "rtmps://a.rtmps.youtube.com/live2",
      streamKey: "abc-123"
    }),
    "rtmps://a.rtmps.youtube.com/live2/abc-123"
  );
});

test("restream target supports stream key placeholders", () => {
  assert.equal(
    buildRestreamTargetUrl({
      ...defaultRestreamSettings,
      enabled: true,
      serverUrl: "rtmps://live-api-s.facebook.com:443/rtmp/{streamKey}",
      streamKey: "fb key"
    }),
    "rtmps://live-api-s.facebook.com:443/rtmp/fb%20key"
  );
});

test("restream target rejects non streaming protocols and private hosts", () => {
  assert.throws(
    () =>
      buildRestreamTargetUrl({
        ...defaultRestreamSettings,
        enabled: true,
        serverUrl: "https://youtube.example/live",
        streamKey: "abc"
      }),
    /RTMP or RTMPS/
  );
  assert.throws(
    () =>
      buildRestreamTargetUrl({
        ...defaultRestreamSettings,
        enabled: true,
        serverUrl: "rtmp://127.0.0.1/live",
        streamKey: "abc"
      }),
    /public streaming host/
  );
});

test("restream settings preserve an existing saved key when the admin leaves the key field blank", () => {
  assert.equal(
    mergeRestreamSettingsInput(
      {
        enabled: true,
        label: "YouTube",
        provider: "youtube",
        serverUrl: "rtmps://a.rtmps.youtube.com/live2",
        streamKey: ""
      },
      {
        ...defaultRestreamSettings,
        streamKey: "existing-key"
      }
    ).streamKey,
    "existing-key"
  );
});

test("restream broadcast metadata is normalized without storing arbitrary payloads", () => {
  const settings = mergeRestreamSettingsInput({
    broadcastDescription: `  ${"d".repeat(5_100)}  `,
    broadcastTitle: `  ${"t".repeat(120)}  `,
    enabled: true,
    provider: "youtube"
  });

  assert.equal(settings.broadcastDescription.length, 5_000);
  assert.equal(settings.broadcastTitle.length, 100);
});

test("admin restream settings never expose the saved stream key", () => {
  assert.deepEqual(
    toAdminRestreamSettings({
      ...defaultRestreamSettings,
      enabled: true,
      provider: "facebook",
      serverUrl: "rtmps://live-api-s.facebook.com:443/rtmp/",
      streamKey: "hidden"
    }),
    {
      broadcastDescription: "",
      broadcastTitle: "",
      enabled: true,
      facebookPageId: "",
      label: "",
      provider: "facebook",
      serverUrl: "rtmps://live-api-s.facebook.com:443/rtmp/",
      streamKeyConfigured: true,
      targetHost: "live-api-s.facebook.com"
    }
  );
});

test("both manual destinations validate URLs and require a separate key before enabling", () => {
  for (const provider of ["youtube", "facebook"]) {
    const settings = {
      ...defaultRestreamSettings,
      enabled: true,
      provider,
      serverUrl: provider === "youtube" ? "rtmps://a.rtmps.youtube.com/live2" : "rtmps://live-api-s.facebook.com:443/rtmp/",
      streamKey: "saved-key"
    };
    assert.doesNotThrow(() => validateManualRestreamSettings(settings));
    assert.throws(() => validateManualRestreamSettings({ ...settings, streamKey: "" }), /server URL and stream key/);
    assert.throws(() => validateManualRestreamSettings({ ...settings, serverUrl: "" }), /server URL and stream key/);
    assert.throws(() => validateManualRestreamSettings({ ...settings, serverUrl: "file:///private/target" }), /RTMP or RTMPS/);
    assert.doesNotThrow(() => validateManualRestreamSettings({ ...settings, enabled: false, streamKey: "" }));
    assert.equal(buildRestreamTargetUrl(settings).endsWith("/saved-key"), true);
  }
});

test("clearing a saved key requires disabling its manual destination", () => {
  const settings = mergeRestreamSettingsInput({
    enabled: true,
    label: "Facebook",
    provider: "facebook",
    serverUrl: "rtmps://live-api-s.facebook.com:443/rtmp/",
    clearStreamKey: true
  }, { ...defaultRestreamSettings, streamKey: "saved-key" });
  assert.equal(settings.streamKey, "");
  assert.throws(() => validateManualRestreamSettings(settings), /Disable the destination/);
  assert.doesNotThrow(() => validateManualRestreamSettings({ ...settings, enabled: false }));
});

test("manual relay destinations ignore legacy OAuth connections and never call broadcast APIs", () => {
  const settingsService = readFileSync(join(process.cwd(), "src/lib/stream/restream-settings-service.ts"), "utf8");
  const syncService = readFileSync(join(process.cwd(), "src/lib/stream/stream-session-sync-service.ts"), "utf8");
  const admin = readFileSync(join(process.cwd(), "src/app/admin/stream/manual-restream-outputs.tsx"), "utf8");
  assert.match(settingsService, /return buildRestreamTargetUrl\(settings\)/);
  assert.doesNotMatch(settingsService + syncService, /facebook-restream|youtube-restream|getActiveFacebookRestreamTargetUrl|syncFacebookRestreams|syncPublicYouTubeRestreams|finishFacebookRestreams/);
  assert.match(admin, /name="serverUrl"/);
  assert.match(admin, /name="streamKey"/);
  assert.match(admin, /type="password"/);
  assert.doesNotMatch(admin, /\/connect|OAuth|configurationId|facebookPageId|broadcastTitle|broadcastDescription/);
});
