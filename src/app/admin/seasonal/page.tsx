import { SeasonalSettingsPanel } from "@/app/admin/seasonal/seasonal-panel";
import { AdminShell } from "@/components/layout/admin-shell";
import { getSeasonalSettings } from "@/lib/admin/seasonal-effects-service";
import { requireUserPermission } from "@/lib/auth/guards";

export const dynamic = "force-dynamic";

export default async function SeasonalSettingsPage() {
  await requireUserPermission("site.manage");
  const settings = await getSeasonalSettings();
  return (
    <AdminShell title="Seasonal decorations" description="Background decorations, seasonal presets and header string lights." requiredPermission="site.manage">
      <SeasonalSettingsPanel initialSettings={settings} />
    </AdminShell>
  );
}
