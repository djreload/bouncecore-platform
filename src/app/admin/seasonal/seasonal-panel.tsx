"use client";

import { useActionState, useEffect, useId, useState, type ReactNode } from "react";
import { Calendar, Lightbulb, Save, Snowflake } from "lucide-react";
import { saveSeasonalSettings, type SeasonalActionState } from "@/app/admin/seasonal/actions";
import { SeasonalCanvas, SeasonalLights, SeasonalSnowBlanket, seasonalSettingsEvent } from "@/components/seasonal/seasonal-site-effects";
import { Button } from "@/components/ui/button";
import { seasonalDecorations, seasonalPresets, type SeasonalSettings } from "@/lib/admin/seasonal-effects-core";

function Field({ label, help, children }: { label: string; help: string; children: (id: string, descriptionId: string) => ReactNode }) {
  const id = useId();
  return <div className="space-y-2"><label className="block text-sm font-semibold" htmlFor={id}>{label}</label>{children(id, `${id}-help`)}<p id={`${id}-help`} className="text-xs text-bc-muted">{help}</p></div>;
}

function Slider({ label, help, value, min, max, step = 1, unit = "", onChange }: { label: string; help: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (value: number) => void }) {
  return <Field label={`${label}: ${value}${unit}`} help={help}>{(id, descriptionId) => <input id={id} aria-describedby={descriptionId} className="w-full accent-bc-electric" type="range" value={value} min={min} max={max} step={step} onChange={(event) => onChange(Number(event.target.value))} />}</Field>;
}

const fieldClass = "w-full min-w-0 rounded-md border border-bc-line bg-bc-ink px-3 py-2 text-sm text-white";
const tabs = [{ id: "background", label: "Background", icon: Snowflake }, { id: "lights", label: "Header lights", icon: Lightbulb }, { id: "schedule", label: "Schedule", icon: Calendar }] as const;

export function SeasonalSettingsPanel({ initialSettings }: { initialSettings: SeasonalSettings }) {
  const [settings, setSettings] = useState(initialSettings);
  const [tab, setTab] = useState<typeof tabs[number]["id"]>("background");
  const [state, action, pending] = useActionState<SeasonalActionState, FormData>(saveSeasonalSettings, { status: "idle" });

  useEffect(() => {
    if (state.status === "success" && state.settings) window.dispatchEvent(new CustomEvent(seasonalSettingsEvent, { detail: state.settings }));
  }, [state]);

  function change<K extends keyof SeasonalSettings>(key: K, value: SeasonalSettings[K]) {
    setSettings((current) => ({ ...current, [key]: value }));
  }
  function light<K extends keyof SeasonalSettings["lights"]>(key: K, value: SeasonalSettings["lights"][K]) {
    setSettings((current) => ({ ...current, lights: { ...current.lights, [key]: value } }));
  }
  function preset(id: string) {
    const selected = seasonalPresets.find((item) => item.id === id);
    if (selected) setSettings((current) => ({ ...current, preset: selected.id, decorations: [...selected.decorations], lights: { ...current.lights, colours: [...selected.colours] } }));
    else change("preset", "custom");
  }

  return (
    <form action={action} className="space-y-6">
      <input name="settings" type="hidden" value={JSON.stringify(settings)} />
      <fieldset disabled={pending} className="min-w-0 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-bc-line pb-5">
          <label className="flex items-center gap-3 text-sm font-semibold"><input type="checkbox" className="h-4 w-4 accent-bc-electric" checked={settings.enabled} onChange={(event) => change("enabled", event.target.checked)} />Enable seasonal decorations</label>
          <Button type="submit" disabled={pending}><Save className="h-4 w-4" aria-hidden="true" />{pending ? "Saving..." : "Save changes"}</Button>
        </div>
        {state.message ? <p role="status" className={`rounded-md border p-3 text-sm ${state.status === "error" ? "border-bc-pink/40 text-bc-pink" : "border-bc-acid/40 text-bc-acid"}`}>{state.message}</p> : null}
        <div className="grid min-w-0 gap-8 xl:grid-cols-[minmax(0,1fr)_minmax(280px,380px)]">
          <div className="min-w-0 space-y-6">
            <Field label="Seasonal preset" help="Applying a preset replaces the decoration mix and light colours. Other adjustments stay unchanged.">{(id, descriptionId) => <select id={id} aria-describedby={descriptionId} className={fieldClass} value={settings.preset} onChange={(event) => preset(event.target.value)}>{seasonalPresets.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}<option value="custom">Custom</option></select>}</Field>
            <nav aria-label="Seasonal settings sections" className="flex flex-wrap gap-1 border-b border-bc-line pb-2">
              {tabs.map(({ id, label, icon: Icon }) => <button type="button" key={id} aria-pressed={tab === id} onClick={() => setTab(id)} className={`bc-focus-ring inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm ${tab === id ? "bg-bc-electric/10 text-bc-electric" : "text-bc-muted"}`}><Icon className="h-4 w-4" aria-hidden="true" />{label}</button>)}
            </nav>
            {tab === "background" ? <div className="space-y-6">
              <fieldset><legend className="mb-3 text-sm font-semibold">Decorations</legend><div className="grid grid-cols-2 gap-3">{seasonalDecorations.map((decoration) => <label key={decoration.id} className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-bc-electric" checked={settings.decorations.includes(decoration.id)} onChange={(event) => change("decorations", event.target.checked ? [...settings.decorations, decoration.id] : settings.decorations.filter((id) => id !== decoration.id))} />{decoration.label}</label>)}</div></fieldset>
              <div className="grid gap-5 sm:grid-cols-2">
                <Slider label="Density" help="Maximum site-background decorations on desktop. Phones are capped at 14, with up to six extra in chat." min={8} max={80} value={settings.density} onChange={(value) => change("density", value)} />
                <Slider label="Falling speed" help="Lower values create a slower drift." min={0.25} max={2} step={0.05} unit="x" value={settings.speed} onChange={(value) => change("speed", value)} />
                <Slider label="Decoration size" help="Scales the original artwork without changing content layout." min={0.5} max={1.8} step={0.1} unit="x" value={settings.size} onChange={(value) => change("size", value)} />
                <Slider label="Opacity" help="Visibility against the site background." min={10} max={85} unit="%" value={settings.opacity} onChange={(value) => change("opacity", value)} />
                <Slider label="Wind" help="Negative values drift left; positive values drift right." min={-1} max={1} step={0.05} value={settings.wind} onChange={(value) => change("wind", value)} />
              </div>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-bc-electric" checked={settings.showOnMobile} onChange={(event) => change("showOnMobile", event.target.checked)} />Show decorations and lights on mobile</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-bc-electric" checked={settings.showInChat} onChange={(event) => change("showInChat", event.target.checked)} />Decorate chat background</label>
              <fieldset className="space-y-4 border-t border-bc-line pt-5">
                <legend className="px-1 text-sm font-semibold">Snow blanket</legend>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-bc-electric" checked={settings.snowBlanket.enabled} onChange={(event) => change("snowBlanket", { ...settings.snowBlanket, enabled: event.target.checked })} />Snow blanket on bottom edges</label>
                <p className="text-xs text-bc-muted">Appears with snowfall or snowflakes, along the page, header, footer and chat edges.</p>
                <Slider label="Snow depth" help="Static snow depth along bottom edges. Header snow is kept shallow to leave navigation clear." min={6} max={32} unit="px" value={settings.snowBlanket.depth} onChange={(value) => change("snowBlanket", { ...settings.snowBlanket, depth: value })} />
              </fieldset>
            </div> : null}
            {tab === "lights" ? <div className="space-y-6">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-bc-electric" checked={settings.lights.enabled} onChange={(event) => light("enabled", event.target.checked)} />Enable header string lights</label>
              <Field label="Light animation" help="Colour modes cycle each bulb through your selected colours. Reduced-motion and battery-saver viewers receive steady lights.">{(id, descriptionId) => <select id={id} aria-describedby={descriptionId} className={fieldClass} value={settings.lights.mode} onChange={(event) => light("mode", event.target.value as SeasonalSettings["lights"]["mode"])}><option value="steady">Steady</option><option value="twinkle">Gentle twinkle</option><option value="chase">Slow chase</option><option value="colour-flash">Christmas colour flash</option><option value="colour-fade">Smooth colour fade</option></select>}</Field>
              {settings.lights.mode.startsWith("colour-") ? <Slider label="Colour change interval" help="Seconds per colour. Lower values alternate faster; the minimum avoids rapid strobing." min={0.8} max={5} step={0.1} unit="s" value={settings.lights.changeIntervalSeconds} onChange={(value) => light("changeIntervalSeconds", value)} /> : null}
              <div className="grid gap-5 sm:grid-cols-2"><Slider label="Brightness" help="Overall strength of the header lights." min={20} max={100} unit="%" value={settings.lights.brightness} onChange={(value) => light("brightness", value)} /><Slider label="Bulb spacing" help="Distance between bulbs along the header." min={24} max={80} unit="px" value={settings.lights.spacing} onChange={(value) => light("spacing", value)} /></div>
              <div className="grid grid-cols-2 gap-4">{settings.lights.colours.map((colour, index) => <Field key={index} label={`Light colour ${index + 1}`} help={colour}>{(id, descriptionId) => <input id={id} aria-describedby={descriptionId} type="color" className="h-10 w-full cursor-pointer rounded border border-bc-line bg-bc-ink p-1" value={colour} onChange={(event) => light("colours", settings.lights.colours.map((value, position) => position === index ? event.target.value : value))} />}</Field>)}</div>
            </div> : null}
            {tab === "schedule" ? <div className="space-y-6">
              <Field label="Start date and time (UTC)" help="Leave empty to start as soon as decorations are enabled.">{(id, descriptionId) => <input id={id} aria-describedby={descriptionId} className={fieldClass} type="datetime-local" value={settings.startsAt?.slice(0, 16) ?? ""} onChange={(event) => change("startsAt", event.target.value ? `${event.target.value}:00.000Z` : null)} />}</Field>
              <Field label="End date and time (UTC)" help="Leave empty to keep decorations enabled until you switch them off.">{(id, descriptionId) => <input id={id} aria-describedby={descriptionId} className={fieldClass} type="datetime-local" value={settings.endsAt?.slice(0, 16) ?? ""} onChange={(event) => change("endsAt", event.target.value ? `${event.target.value}:00.000Z` : null)} />}</Field>
              <p className="text-xs text-bc-muted">The master enable switch must be on for scheduled decorations.</p>
            </div> : null}
          </div>
          <aside className="min-w-0 space-y-3 self-start xl:sticky xl:top-6">
            <h3 className="text-sm font-semibold">Draft preview</h3>
            <div className="relative h-80 overflow-hidden rounded-md border border-bc-line bg-bc-void" data-seasonal-preview>
              <SeasonalCanvas settings={settings} preview />
              <div className="relative h-12 border-b border-bc-line bg-bc-ink"><SeasonalSnowBlanket settings={settings} surface="header" /><SeasonalLights settings={settings} /></div>
              <div className="absolute inset-x-8 top-24 h-28 isolate overflow-hidden rounded-md border border-bc-line bg-bc-panel">
                {settings.showInChat ? <><SeasonalCanvas settings={settings} preview surface="chat" /><SeasonalSnowBlanket settings={settings} /></> : null}
                <div className="relative z-10 mx-3 mt-3 rounded border border-bc-line bg-bc-ink px-3 py-2 text-xs"><span className="font-semibold">Reload</span><p className="mt-1 text-bc-muted">See you on the dancefloor.</p></div>
              </div>
              <SeasonalSnowBlanket settings={settings} />
            </div>
            <p className="text-xs text-bc-muted">Unsaved preview. Reduced-motion and your account performance preferences also apply here.</p>
          </aside>
        </div>
      </fieldset>
    </form>
  );
}
