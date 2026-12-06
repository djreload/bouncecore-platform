export const seasonalDecorations = [
  { id: "snow", label: "Snowfall", asset: null, size: 4 },
  { id: "snowflake", label: "Snowflakes", asset: "/seasonal/snowflake.svg", size: 20 },
  { id: "santa", label: "Santa heads", asset: "/seasonal/santa.svg", size: 30 },
  { id: "pumpkin", label: "Pumpkins", asset: "/seasonal/pumpkin.svg", size: 28 },
  { id: "ghost", label: "Ghosts", asset: "/seasonal/ghost.svg", size: 26 },
  { id: "bat", label: "Bats", asset: "/seasonal/bat.svg", size: 30 },
  { id: "leaf", label: "Autumn leaves", asset: "/seasonal/leaf.svg", size: 24 },
  { id: "flower", label: "Spring blossoms", asset: "/seasonal/flower.svg", size: 22 }
] as const;

export type SeasonalDecoration = typeof seasonalDecorations[number]["id"];
export type SeasonalPreset = "christmas" | "halloween" | "autumn" | "spring" | "custom";
export type SeasonalSettings = {
  enabled: boolean;
  preset: SeasonalPreset;
  showOnMobile: boolean;
  showInChat: boolean;
  snowBlanket: { enabled: boolean; depth: number };
  decorations: SeasonalDecoration[];
  density: number;
  speed: number;
  size: number;
  opacity: number;
  wind: number;
  startsAt: string | null;
  endsAt: string | null;
  lights: {
    enabled: boolean;
    mode: "steady" | "twinkle" | "chase" | "colour-flash" | "colour-fade";
    changeIntervalSeconds: number;
    brightness: number;
    spacing: number;
    colours: string[];
  };
};

export const seasonalPresets: Array<{
  id: Exclude<SeasonalPreset, "custom">;
  label: string;
  decorations: SeasonalDecoration[];
  colours: string[];
}> = [
  { id: "christmas", label: "Christmas", decorations: ["snow", "snowflake", "santa"], colours: ["#ff4e68", "#66dc8b", "#ffd76a", "#6acbff"] },
  { id: "halloween", label: "Halloween", decorations: ["pumpkin", "ghost", "bat"], colours: ["#ff9738", "#b68aff", "#98e65d", "#ff9738"] },
  { id: "autumn", label: "Autumn", decorations: ["leaf"], colours: ["#f6ad55", "#f7cf75", "#d6744f", "#f6ad55"] },
  { id: "spring", label: "Spring", decorations: ["flower"], colours: ["#ff9ebc", "#9ee6c1", "#fff0a4", "#abdfff"] }
];

export function defaultSeasonalSettings(): SeasonalSettings {
  return {
    enabled: false,
    preset: "christmas",
    showOnMobile: true,
    showInChat: true,
    snowBlanket: { enabled: true, depth: 18 },
    decorations: ["snow", "snowflake", "santa"],
    density: 36,
    speed: 0.7,
    size: 1,
    opacity: 55,
    wind: 0.15,
    startsAt: null,
    endsAt: null,
    lights: { enabled: true, mode: "colour-flash", changeIntervalSeconds: 1.2, brightness: 70, spacing: 44, colours: [...seasonalPresets[0].colours] }
  };
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

// Only bounded numbers, known decoration IDs and hex colours reach the renderer.
export function normalizeSeasonalSettings(value: unknown, strict = false): SeasonalSettings {
  const source = record(value);
  const lights = record(source.lights);
  const snowBlanket = record(source.snowBlanket);
  const fallback = defaultSeasonalSettings();
  function number(input: unknown, defaultValue: number, min: number, max: number, label: string) {
    if (typeof input === "number" && Number.isFinite(input) && input >= min && input <= max) return input;
    if (strict) throw new Error(`${label} must be between ${min} and ${max}.`);
    return defaultValue;
  }
  function date(input: unknown) {
    if (input === null || input === "" || input === undefined) return null;
    if (typeof input === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{3})?)?Z$/.test(input) && Number.isFinite(Date.parse(input))) {
      const normalized = new Date(input).toISOString();
      if (normalized.slice(0, 16) === input.slice(0, 16)) return normalized;
    }
    if (strict) throw new Error("Schedule dates must be valid UTC dates.");
    return null;
  }
  const knownIds = new Set<string>(seasonalDecorations.map((decoration) => decoration.id));
  const validDecorations = Array.isArray(source.decorations) && source.decorations.every((id) => typeof id === "string" && knownIds.has(id));
  const validColours = Array.isArray(lights.colours) && lights.colours.length >= 1 && lights.colours.length <= 6 && lights.colours.every((colour) => typeof colour === "string" && /^#[0-9a-f]{6}$/i.test(colour));
  const validPreset = [...seasonalPresets.map((preset) => preset.id), "custom"].includes(source.preset as SeasonalPreset);
  const validMode = ["steady", "twinkle", "chase", "colour-flash", "colour-fade"].includes(lights.mode as string);
  if (strict && (!validDecorations || !validColours || !validPreset || !validMode)) throw new Error("Choose valid decorations, a preset and light colours.");
  if (strict && [source.enabled, source.showOnMobile, lights.enabled].some((flag) => typeof flag !== "boolean")) throw new Error("Enable switches must be true or false.");
  if (strict && [source.showInChat, snowBlanket.enabled].some((flag) => flag !== undefined && typeof flag !== "boolean")) throw new Error("Chat and snow blanket switches must be true or false.");
  const settings: SeasonalSettings = {
    enabled: typeof source.enabled === "boolean" ? source.enabled : fallback.enabled,
    preset: validPreset ? source.preset as SeasonalPreset : fallback.preset,
    showOnMobile: typeof source.showOnMobile === "boolean" ? source.showOnMobile : fallback.showOnMobile,
    showInChat: typeof source.showInChat === "boolean" ? source.showInChat : fallback.showInChat,
    snowBlanket: {
      enabled: typeof snowBlanket.enabled === "boolean" ? snowBlanket.enabled : fallback.snowBlanket.enabled,
      depth: number(snowBlanket.depth === undefined ? fallback.snowBlanket.depth : snowBlanket.depth, fallback.snowBlanket.depth, 6, 32, "Snow blanket depth")
    },
    decorations: validDecorations ? [...new Set(source.decorations as SeasonalDecoration[])] : fallback.decorations,
    density: Math.round(number(source.density, fallback.density, 8, 80, "Density")),
    speed: number(source.speed, fallback.speed, 0.25, 2, "Speed"),
    size: number(source.size, fallback.size, 0.5, 1.8, "Size"),
    opacity: number(source.opacity, fallback.opacity, 10, 85, "Opacity"),
    wind: number(source.wind, fallback.wind, -1, 1, "Wind"),
    startsAt: date(source.startsAt),
    endsAt: date(source.endsAt),
    lights: {
      enabled: typeof lights.enabled === "boolean" ? lights.enabled : fallback.lights.enabled,
      mode: validMode ? lights.mode as SeasonalSettings["lights"]["mode"] : fallback.lights.mode,
      changeIntervalSeconds: number(lights.changeIntervalSeconds === undefined ? fallback.lights.changeIntervalSeconds : lights.changeIntervalSeconds, fallback.lights.changeIntervalSeconds, 0.8, 5, "Colour change interval"),
      brightness: number(lights.brightness, fallback.lights.brightness, 20, 100, "Light brightness"),
      spacing: number(lights.spacing, fallback.lights.spacing, 24, 80, "Light spacing"),
      colours: validColours ? (lights.colours as string[]).map((colour) => colour.toLowerCase()) : fallback.lights.colours
    }
  };
  if (settings.startsAt && settings.endsAt && Date.parse(settings.endsAt) <= Date.parse(settings.startsAt)) {
    if (strict) throw new Error("The end must be after the start.");
    return { ...settings, enabled: false };
  }
  return settings;
}

export function seasonalSettingsActive(settings: SeasonalSettings, now: number) {
  return settings.enabled && (!settings.startsAt || now >= Date.parse(settings.startsAt)) && (!settings.endsAt || now < Date.parse(settings.endsAt));
}

export function seasonalParticleBudget(settings: SeasonalSettings, options: { mobile: boolean; reducedMotion: boolean; animationsEnabled: boolean; particlesEnabled: boolean }) {
  if (options.reducedMotion || !options.animationsEnabled || !options.particlesEnabled || !settings.decorations.length || (options.mobile && !settings.showOnMobile)) return 0;
  return Math.min(settings.density, options.mobile ? 14 : 80);
}

export const seasonalFrameInterval = (mobile: boolean) => mobile ? 100 : 66;

export function seasonalChatParticleBudget(settings: SeasonalSettings, options: Parameters<typeof seasonalParticleBudget>[1]) {
  return settings.showInChat ? Math.min(seasonalParticleBudget(settings, options), options.mobile ? 6 : 12) : 0;
}

export function seasonalSnowBlanketEnabled(settings: SeasonalSettings) {
  return settings.snowBlanket.enabled && settings.decorations.some((id) => id === "snow" || id === "snowflake");
}

export function seasonalLightCycle(lights: SeasonalSettings["lights"]) {
  const count = Math.max(2, lights.colours.length);
  return { animationName: `bc-seasonal-colours-${count}`, durationSeconds: count * lights.changeIntervalSeconds };
}

export function seasonalBulbColours(colours: string[], index: number) {
  return Array.from({ length: 6 }, (_, offset) => colours[(index + offset) % colours.length]);
}

export function seasonalRouteAllowed(pathname: string | null) {
  return !pathname || !["/rave-wars/", "/games/", "/overlay/"].some((prefix) => pathname.startsWith(prefix));
}
