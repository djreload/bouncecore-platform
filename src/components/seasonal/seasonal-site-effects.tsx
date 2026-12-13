"use client";

import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode, type RefObject } from "react";
import { usePathname } from "next/navigation";
import { usePerformancePreferences } from "@/components/performance/use-performance-preferences";
import {
  defaultSeasonalSettings,
  normalizeSeasonalSettings,
  seasonalBulbColours,
  seasonalChatParticleBudget,
  seasonalDecorations,
  seasonalFrameInterval,
  seasonalLightCycle,
  seasonalParticleBudget,
  seasonalRouteAllowed,
  seasonalSettingsActive,
  seasonalSnowBlanketEnabled,
  type SeasonalSettings
} from "@/lib/admin/seasonal-effects-core";

export const seasonalSettingsEvent = "bouncecore:seasonal-settings";
const SeasonalContext = createContext({ settings: defaultSeasonalSettings(), active: false });

function subscribeVisibility(callback: () => void) {
  document.addEventListener("visibilitychange", callback);
  return () => document.removeEventListener("visibilitychange", callback);
}
function subscribeMedia(query: string, callback: () => void) {
  const media = window.matchMedia(query);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}
const mobileQuery = "(max-width: 767px), (pointer: coarse)";
const motionQuery = "(prefers-reduced-motion: reduce)";
const subscribeMobile = (callback: () => void) => subscribeMedia(mobileQuery, callback);
const subscribeMotion = (callback: () => void) => subscribeMedia(motionQuery, callback);
const serverFalse = () => false;
const serverTrue = () => true;

function useSeasonalEnvironment() {
  return {
    visible: useSyncExternalStore(subscribeVisibility, () => document.visibilityState !== "hidden", serverTrue),
    mobile: useSyncExternalStore(subscribeMobile, () => window.matchMedia(mobileQuery).matches, serverFalse),
    reducedMotion: useSyncExternalStore(subscribeMotion, () => window.matchMedia(motionQuery).matches, serverTrue)
  };
}

export function SeasonalSiteProvider({ initialSettings, children }: { initialSettings: SeasonalSettings; children: ReactNode }) {
  const [settings, setSettings] = useState(initialSettings);
  const [now, setNow] = useState(0);
  const pathname = usePathname();
  const environment = useSeasonalEnvironment();
  const { effective } = usePerformancePreferences();
  const active = seasonalSettingsActive(settings, now) && !(environment.mobile && !settings.showOnMobile) && seasonalRouteAllowed(pathname);
  const backgroundEnabled = active && seasonalParticleBudget(settings, { ...environment, ...effective }) > 0;

  useEffect(() => {
    const controller = new AbortController();
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    function apply(value: unknown) {
      const normalized = normalizeSeasonalSettings(value);
      setSettings((previous) => JSON.stringify(previous) === JSON.stringify(normalized) ? previous : normalized);
    }
    async function refresh() {
      if (document.visibilityState === "hidden") return;
      try {
        const response = await fetch("/api/site/seasonal", { cache: "no-store", signal: controller.signal });
        if (response.ok) apply(await response.json());
      } catch { /* Retain the last known setting during a connection interruption. */ }
    }
    function schedule() {
      if (!disposed) timer = setTimeout(async () => { await refresh(); schedule(); }, 60_000 + Math.random() * 10_000);
    }
    function handleSaved(event: Event) { apply((event as CustomEvent).detail); }
    function onVisible() { if (document.visibilityState !== "hidden") void refresh(); }
    schedule();
    window.addEventListener(seasonalSettingsEvent, handleSaved);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      disposed = true;
      controller.abort();
      clearTimeout(timer);
      window.removeEventListener(seasonalSettingsEvent, handleSaved);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  useEffect(() => {
    if (!environment.visible) return;
    let timer: ReturnType<typeof setTimeout>;
    function tick() {
      const time = Date.now();
      setNow(time);
      const boundaries = [settings.startsAt, settings.endsAt].flatMap((date) => date && Date.parse(date) > time ? [Date.parse(date) - time] : []);
      timer = setTimeout(tick, Math.min(60_000, ...boundaries));
    }
    timer = setTimeout(tick, 0);
    return () => clearTimeout(timer);
  }, [settings.startsAt, settings.endsAt, environment.visible]);

  useEffect(() => {
    document.documentElement.dataset.bcSeasonalBackground = String(backgroundEnabled);
    return () => { delete document.documentElement.dataset.bcSeasonalBackground; };
  }, [backgroundEnabled]);

  return (
    <SeasonalContext.Provider value={{ settings, active }}>
      {backgroundEnabled ? <SeasonalCanvas settings={settings} /> : null}
      <SeasonalSnowBlanket surface="page" />
      {children}
    </SeasonalContext.Provider>
  );
}

type Particle = { x: number; y: number; size: number; speed: number; phase: number; decoration: typeof seasonalDecorations[number] };

export function SeasonalCanvas({ settings, preview = false, surface = "site" }: { settings: SeasonalSettings; preview?: boolean; surface?: "site" | "chat" }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { effective } = usePerformancePreferences();
  const environment = useSeasonalEnvironment();
  const count = (surface === "chat" ? seasonalChatParticleBudget : seasonalParticleBudget)(settings, { ...environment, ...effective });

  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context || !environment.visible || !count) return;
    let disposed = false;
    let inView = true;
    let assetsReady = false;
    let frame = 0;
    let timer: ReturnType<typeof setTimeout>;
    let width = 0;
    let height = 0;
    let particles: Particle[] = [];
    let lastTime = 0;
    const images = new Map<string, HTMLImageElement>();
    const enabled = seasonalDecorations.filter((decoration) => settings.decorations.includes(decoration.id));
    // Snow is the fine background texture; larger characters stay occasional.
    const weighted = enabled.flatMap((decoration) => Array.from({ length: decoration.id === "snow" ? 5 : decoration.id === "snowflake" ? 2 : 1 }, () => decoration));
    function resize() {
      if (!canvas || !context) return;
      const rect = canvas.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      const pixelBudget = environment.mobile ? 600_000 : 2_000_000;
      const ratio = Math.min(window.devicePixelRatio || 1, 1.25, Math.sqrt(pixelBudget / Math.max(1, width * height)));
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      particles = Array.from({ length: count }, () => {
        const decoration = weighted[Math.floor(Math.random() * weighted.length)];
        return { x: Math.random() * width, y: Math.random() * height, size: decoration.size * settings.size * (0.7 + Math.random() * 0.6), speed: 14 + Math.random() * 22, phase: Math.random() * Math.PI * 2, decoration };
      });
    }
    function draw(time: number) {
      if (disposed || !inView || !canvas || !context) return;
      const elapsed = lastTime ? Math.min((time - lastTime) / 1000, 0.2) : 0;
      lastTime = time;
      context.clearRect(0, 0, width, height);
      context.globalAlpha = (surface === "chat" ? Math.min(settings.opacity, 45) : settings.opacity) / 100;
      context.fillStyle = "#e6f5ff";
      for (const particle of particles) {
        particle.y += particle.speed * settings.speed * elapsed;
        particle.x += (settings.wind * 25 + Math.sin(time / 2500 + particle.phase) * 5) * elapsed;
        if (particle.y > height + particle.size) { particle.y = -particle.size; particle.x = Math.random() * width; }
        if (particle.x > width + particle.size) particle.x = -particle.size;
        if (particle.x < -particle.size) particle.x = width + particle.size;
        if (particle.decoration.asset) {
          const image = images.get(particle.decoration.asset);
          if (image) context.drawImage(image, particle.x, particle.y, particle.size, particle.size);
        } else {
          context.beginPath();
          context.arc(particle.x, particle.y, particle.size / 2, 0, Math.PI * 2);
          context.fill();
        }
      }
      timer = setTimeout(() => { frame = requestAnimationFrame(draw); }, seasonalFrameInterval(environment.mobile));
    }
    const observer = new ResizeObserver(resize);
    const intersection = preview ? new IntersectionObserver(([entry]) => {
      if (inView === entry.isIntersecting) return;
      inView = entry.isIntersecting;
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      lastTime = 0;
      if (inView && assetsReady && !disposed) frame = requestAnimationFrame(draw);
    }) : null;
    intersection?.observe(canvas);
    observer.observe(canvas);
    resize();
    const loading = enabled.filter((decoration) => decoration.asset).map(async (decoration) => {
      const image = new Image();
      image.src = decoration.asset!;
      try { await image.decode(); images.set(decoration.asset!, image); } catch { /* A missing ornament never breaks the page. */ }
    });
    void Promise.all(loading).then(() => { assetsReady = true; if (!disposed && inView) frame = requestAnimationFrame(draw); });
    return () => { disposed = true; clearTimeout(timer); cancelAnimationFrame(frame); observer.disconnect(); intersection?.disconnect(); context.clearRect(0, 0, width, height); };
  }, [settings, count, environment.mobile, environment.visible, surface, preview]);

  return <canvas ref={ref} aria-hidden="true" className="bc-seasonal-canvas" data-seasonal-surface={surface} data-particle-budget={count} style={{ position: preview ? "absolute" : "fixed", inset: 0, width: "100%", height: "100%", zIndex: 0, pointerEvents: "none" }} />;
}

export function SeasonalSnowBlanket({ surface = "edge", settings: previewSettings }: { surface?: "page" | "edge" | "header"; settings?: SeasonalSettings }) {
  const context = useContext(SeasonalContext);
  const settings = previewSettings ?? context.settings;
  if ((!previewSettings && !context.active) || !seasonalSnowBlanketEnabled(settings)) return null;
  return <div aria-hidden="true" className="bc-seasonal-snowbank" data-snow-surface={surface} style={{
    position: surface === "page" ? "fixed" : "absolute",
    left: 0, right: 0, bottom: 0, zIndex: 0, pointerEvents: "none",
    "--bc-snow-depth": `${surface === "header" ? Math.min(settings.snowBlanket.depth * 0.5, 12) : settings.snowBlanket.depth}px`
  } as CSSProperties} />;
}

export function SeasonalChatBackground({ composerRef }: { composerRef?: RefObject<HTMLDivElement | null> }) {
  const ref = useRef<HTMLDivElement>(null);
  const { active, settings } = useContext(SeasonalContext);
  useEffect(() => {
    const background = ref.current;
    const composer = composerRef?.current;
    if (!background || !composer) return;
    // Anchor snow above the composer without changing chat height or scroll geometry.
    const observer = new ResizeObserver(() => { background.style.bottom = `${composer.getBoundingClientRect().height}px`; });
    observer.observe(composer);
    return () => observer.disconnect();
  }, [composerRef, active, settings.showInChat]);
  if (!active || !settings.showInChat) return null;
  return <div ref={ref} aria-hidden="true" className="bc-seasonal-chat-background" data-bc-seasonal-chat-background>
    <SeasonalCanvas settings={settings} preview surface="chat" />
    <SeasonalSnowBlanket />
  </div>;
}

export function SeasonalLights({ settings }: { settings: SeasonalSettings }) {
  const ref = useRef<HTMLDivElement>(null);
  const [bulbs, setBulbs] = useState(12);
  const { effective } = usePerformancePreferences();
  const environment = useSeasonalEnvironment();
  const animate = environment.visible && !environment.reducedMotion && effective.animationsEnabled;
  const cycle = seasonalLightCycle(settings.lights);
  useEffect(() => {
    const row = ref.current;
    if (!row) return;
    const observer = new ResizeObserver(([entry]) => setBulbs(Math.min(160, Math.ceil(entry.contentRect.width / settings.lights.spacing) + 1)));
    observer.observe(row);
    return () => observer.disconnect();
  }, [settings.lights.spacing, settings.lights.enabled]);
  if (!settings.lights.enabled) return null;
  return (
    <div ref={ref} aria-hidden="true" className="bc-seasonal-lights" data-mode={animate ? settings.lights.mode : "steady"} style={{
      "--bc-light-spacing": `${settings.lights.spacing}px`,
      "--bc-light-brightness": settings.lights.brightness / 100,
      "--bc-light-cycle-duration": `${cycle.durationSeconds}s`,
      "--bc-light-cycle-name": cycle.animationName
    } as CSSProperties}>
      {Array.from({ length: bulbs }, (_, index) => {
        const colours = seasonalBulbColours(settings.lights.colours, index);
        return <i key={index} style={{
          "--bc-bulb-colour": colours[0],
          "--bc-bulb-delay": `${-(index % 8) * 0.65}s`,
          ...Object.fromEntries(colours.map((colour, position) => [`--bc-cycle-${position}`, colour]))
        } as CSSProperties} />;
      })}
    </div>
  );
}

export function SeasonalHeaderLights() {
  const { active, settings } = useContext(SeasonalContext);
  return active ? <SeasonalLights settings={settings} /> : null;
}
