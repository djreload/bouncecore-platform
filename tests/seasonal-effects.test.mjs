import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { defaultSeasonalSettings, normalizeSeasonalSettings, seasonalDecorations, seasonalParticleBudget, seasonalPresets, seasonalSettingsActive, seasonalFrameInterval, seasonalRouteAllowed, seasonalLightCycle, seasonalBulbColours, seasonalChatParticleBudget, seasonalSnowBlanketEnabled } from "../src/lib/admin/seasonal-effects-core.ts";

test("seasonal defaults are disabled, independently allocated and safe", () => {
  const defaults = defaultSeasonalSettings();
  assert.equal(defaults.enabled, false);
  assert.deepEqual(normalizeSeasonalSettings(null), defaults);
  assert.deepEqual(normalizeSeasonalSettings(defaults, true), defaults);
  defaults.lights.colours[0] = "#000000";
  assert.notEqual(defaultSeasonalSettings().lights.colours[0], "#000000");
});

test("seasonal presets reference only bundled, self-contained original assets", () => {
  const ids = new Set(seasonalDecorations.map((decoration) => decoration.id));
  for (const preset of seasonalPresets) for (const id of preset.decorations) assert.ok(ids.has(id));
  for (const decoration of seasonalDecorations) {
    if (!decoration.asset) continue;
    const svg = readFileSync(new URL(`../public${decoration.asset}`, import.meta.url), "utf8");
    assert.match(svg, /viewBox=/);
    assert.doesNotMatch(svg, /<script|onload=|<foreignObject|href=|url\(/i);
  }
});

test("seasonal validation rejects CSS, unknown assets and malformed switches", () => {
  const defaults = defaultSeasonalSettings();
  assert.throws(() => normalizeSeasonalSettings({ ...defaults, decorations: ["<script>"] }, true));
  assert.throws(() => normalizeSeasonalSettings({ ...defaults, enabled: "true" }, true));
  assert.throws(() => normalizeSeasonalSettings({ ...defaults, lights: { ...defaults.lights, colours: ["url(https://tracker.invalid)"] } }, true));
  assert.throws(() => normalizeSeasonalSettings({ ...defaults, lights: { ...defaults.lights, mode: "strobe" } }, true));
  assert.deepEqual(normalizeSeasonalSettings({ decorations: ["unknown"] }).decorations, defaults.decorations);
  assert.deepEqual(normalizeSeasonalSettings({ ...defaults, decorations: ["snow", "snow"] }, true).decorations, ["snow"]);
});

test("seasonal validation bounds every numeric control", () => {
  for (const [key, value] of Object.entries({ density: 10000, speed: Infinity, size: -1, opacity: 100, wind: NaN })) {
    assert.throws(() => normalizeSeasonalSettings({ ...defaultSeasonalSettings(), [key]: value }, true));
  }
  assert.throws(() => normalizeSeasonalSettings({ ...defaultSeasonalSettings(), lights: { ...defaultSeasonalSettings().lights, spacing: 0 } }, true));
});

test("seasonal UTC schedules activate and stop at the exact boundaries", () => {
  const settings = normalizeSeasonalSettings({ ...defaultSeasonalSettings(), enabled: true, startsAt: "2026-12-01T00:00:00Z", endsAt: "2027-01-02T00:00:00Z" }, true);
  assert.equal(seasonalSettingsActive(settings, Date.parse(settings.startsAt) - 1), false);
  assert.equal(seasonalSettingsActive(settings, Date.parse(settings.startsAt)), true);
  assert.equal(seasonalSettingsActive(settings, Date.parse(settings.endsAt)), false);
  assert.equal(seasonalSettingsActive({ ...settings, enabled: false }, Date.parse(settings.startsAt)), false);
  assert.throws(() => normalizeSeasonalSettings({ ...settings, endsAt: settings.startsAt }, true));
  assert.throws(() => normalizeSeasonalSettings({ ...settings, startsAt: "not a date" }, true));
  assert.throws(() => normalizeSeasonalSettings({ ...settings, startsAt: "2026-02-30T00:00:00Z" }, true));
  assert.equal(normalizeSeasonalSettings({ ...settings, endsAt: settings.startsAt }).enabled, false);
});

test("seasonal backgrounds exclude transparent broadcast overlays and full-screen games", () => {
  assert.equal(seasonalRouteAllowed("/overlay/stars"), false);
  assert.equal(seasonalRouteAllowed("/rave-wars/example"), false);
  assert.equal(seasonalRouteAllowed("/games/pool"), false);
  for (const path of ["/", "/live", "/games", "/account", "/admin/seasonal"]) assert.equal(seasonalRouteAllowed(path), true);
});

test("seasonal animation budgets honour mobile, reduced motion and performance preferences", () => {
  const settings = { ...defaultSeasonalSettings(), density: 80 };
  const options = { mobile: false, reducedMotion: false, animationsEnabled: true, particlesEnabled: true };
  assert.equal(seasonalParticleBudget(settings, options), 80);
  assert.equal(seasonalParticleBudget(settings, { ...options, mobile: true }), 14);
  for (const override of [{ reducedMotion: true }, { animationsEnabled: false }, { particlesEnabled: false }]) assert.equal(seasonalParticleBudget(settings, { ...options, ...override }), 0);
  assert.equal(seasonalParticleBudget({ ...settings, showOnMobile: false }, { ...options, mobile: true }), 0);
  assert.equal(seasonalParticleBudget({ ...settings, decorations: [] }, options), 0);
  assert.equal(seasonalFrameInterval(true), 100);
  assert.ok(seasonalFrameInterval(false) >= 66);
});

test("seasonal writes require site management and background stays isolated", () => {
  const action = readFileSync(new URL("../src/app/admin/seasonal/actions.ts", import.meta.url), "utf8");
  assert.ok(action.indexOf('hasPermission(actor, "site.manage")') < action.indexOf("await updateSeasonalSettings"));
  const canvas = readFileSync(new URL("../src/components/seasonal/seasonal-site-effects.tsx", import.meta.url), "utf8");
  assert.match(canvas, /pointerEvents: "none"/);
  assert.match(canvas, /zIndex: 0/);
  assert.match(canvas, /cancelAnimationFrame/);
  assert.match(canvas, /visibilityState/);
  assert.doesNotMatch(canvas, /dangerouslySetInnerHTML/);
});

test("seasonal lights accept colour flash and fade with a backwards-compatible interval", () => {
  for (const mode of ["colour-flash", "colour-fade", "chase", "twinkle", "steady"]) {
    const settings = defaultSeasonalSettings();
    settings.lights.mode = mode;
    delete settings.lights.changeIntervalSeconds;
    const normalized = normalizeSeasonalSettings(settings, true);
    assert.equal(normalized.lights.mode, mode);
    assert.equal(normalized.lights.changeIntervalSeconds, 1.2);
  }
});

test("seasonal light interval rejects rapid strobing and invalid speeds", () => {
  for (const value of [0, 0.1, 0.79, 5.1, Infinity, NaN, null, "1.2"]) {
    const settings = defaultSeasonalSettings();
    settings.lights.changeIntervalSeconds = value;
    assert.throws(() => normalizeSeasonalSettings(settings, true), /Colour change interval/);
    assert.equal(normalizeSeasonalSettings(settings).lights.changeIntervalSeconds, 1.2);
  }
});

test("every bulb cycles all selected colours at the configured per-colour interval", () => {
  for (let count = 1; count <= 6; count++) {
    const colours = ["#ff0000", "#00ff00", "#0000ff", "#ffff00", "#ff00ff", "#00ffff"].slice(0, count);
    const lights = { ...defaultSeasonalSettings().lights, colours, changeIntervalSeconds: 0.8 };
    const cycle = seasonalLightCycle(lights);
    assert.equal(cycle.animationName, `bc-seasonal-colours-${Math.max(2, count)}`);
    assert.equal(cycle.durationSeconds, Math.max(2, count) * 0.8);
    assert.deepEqual(new Set(seasonalBulbColours(colours, 5)), new Set(colours));
    assert.equal(seasonalBulbColours(colours, 0)[0], colours[0]);
    assert.equal(seasonalBulbColours(colours, 1)[0], colours[1 % count]);
  }
});

test("chat decorations and snow blanket settings remain compatible with existing seasons", () => {
  const legacy = defaultSeasonalSettings();
  delete legacy.showInChat;
  delete legacy.snowBlanket;
  const settings = normalizeSeasonalSettings(legacy, true);
  assert.equal(settings.showInChat, true);
  assert.deepEqual(settings.snowBlanket, { enabled: true, depth: 18 });
  assert.throws(() => normalizeSeasonalSettings({ ...settings, showInChat: "yes" }, true));
  assert.throws(() => normalizeSeasonalSettings({ ...settings, snowBlanket: { enabled: "yes", depth: 18 } }, true));
  for (const depth of [0, 5, 33, Infinity, NaN]) assert.throws(() => normalizeSeasonalSettings({ ...settings, snowBlanket: { enabled: true, depth } }, true), /Snow blanket depth/);
});

test("chat particles have a small separate budget and honour motion and performance choices", () => {
  const settings = defaultSeasonalSettings();
  const options = { mobile: false, reducedMotion: false, animationsEnabled: true, particlesEnabled: true };
  assert.equal(seasonalChatParticleBudget(settings, options), 12);
  assert.equal(seasonalChatParticleBudget(settings, { ...options, mobile: true }), 6);
  assert.equal(seasonalChatParticleBudget({ ...settings, showInChat: false }, options), 0);
  assert.equal(seasonalChatParticleBudget({ ...settings, showOnMobile: false }, { ...options, mobile: true }), 0);
  for (const override of [{ animationsEnabled: false }, { particlesEnabled: false }, { reducedMotion: true }]) assert.equal(seasonalChatParticleBudget(settings, { ...options, ...override }), 0);
});

test("snow blankets only accompany snow decorations and never other seasons by accident", () => {
  const settings = defaultSeasonalSettings();
  assert.equal(seasonalSnowBlanketEnabled(settings), true);
  assert.equal(seasonalSnowBlanketEnabled({ ...settings, decorations: ["snowflake"] }), true);
  assert.equal(seasonalSnowBlanketEnabled({ ...settings, decorations: ["pumpkin", "ghost"] }), false);
  assert.equal(seasonalSnowBlanketEnabled({ ...settings, decorations: [] }), false);
  assert.equal(seasonalSnowBlanketEnabled({ ...settings, snowBlanket: { enabled: false, depth: 18 } }), false);
  const asset = readFileSync(new URL("../public/seasonal/snowbank.svg", import.meta.url), "utf8");
  assert.doesNotMatch(asset, /<script|onload=|<foreignObject|href=|url\(/i);
});

test("seasonal chat decorations preserve the existing scroll container and composer", () => {
  const panel = readFileSync(new URL("../src/app/chat/chat-room-panel.tsx", import.meta.url), "utf8");
  const effects = readFileSync(new URL("../src/components/seasonal/seasonal-site-effects.tsx", import.meta.url), "utf8");
  assert.match(panel, /<SeasonalChatBackground composerRef=\{seasonalComposerRef\}/);
  assert.match(panel, /ref=\{messagesViewportRef\}/);
  assert.match(panel, /data-chat-composer/);
  assert.match(effects, /IntersectionObserver/);
  assert.match(effects, /background\.style\.bottom/);
  const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
  assert.match(css, /\.bc-seasonal-chat-background\s*\{[^}]*z-index: -1;[^}]*pointer-events: none;/);
});
