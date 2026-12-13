import type { Prisma } from "@prisma/client";
import { normalizeSeasonalSettings, type SeasonalSettings } from "@/lib/admin/seasonal-effects-core";
import { prisma } from "@/lib/db/prisma";

export const seasonalSettingsKey = "site.seasonal_effects";
let cached: { settings: SeasonalSettings; until: number } | undefined;
let inFlight: Promise<SeasonalSettings> | undefined;

export async function getSeasonalSettings(): Promise<SeasonalSettings> {
  if (cached && Date.now() < cached.until) return cached.settings;
  // Coalesce simultaneous page/API reads; viewers do not each cause a DB query.
  if (!inFlight) {
    inFlight = prisma.appSetting.findUnique({ where: { key: seasonalSettingsKey }, select: { value: true } })
      .then((row) => {
        const settings = normalizeSeasonalSettings(row?.value);
        cached = { settings, until: Date.now() + 15_000 };
        return settings;
      }).finally(() => { inFlight = undefined; });
  }
  return inFlight;
}

export async function updateSeasonalSettings(value: unknown, actorId: string) {
  const settings = normalizeSeasonalSettings(value, true);
  const data = {
    description: "Seasonal background decorations, header lights and UTC schedule.",
    isSecret: false,
    value: settings as unknown as Prisma.InputJsonValue
  };
  await prisma.$transaction(async (transaction) => {
    await transaction.appSetting.upsert({ where: { key: seasonalSettingsKey }, create: { key: seasonalSettingsKey, ...data }, update: data });
    await transaction.auditLog.create({ data: { actorId, action: "site.seasonal.update", target: `app-setting:${seasonalSettingsKey}`, severity: "info", metadata: { enabled: settings.enabled, preset: settings.preset } } });
  });
  cached = { settings, until: Date.now() + 15_000 };
  return settings;
}
