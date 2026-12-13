import { AutoDjControlPanel } from "@/app/admin/auto-dj/auto-dj-control-panel";
import { AdminShell } from "@/components/layout/admin-shell";
import { requireUserPermission } from "@/lib/auth/guards";
import { getAutoDjPublicState } from "@/lib/stream/auto-dj-service";

export const dynamic = "force-dynamic";

export default async function AdminAutoDjPage() {
  await requireUserPermission("stream.settings.manage");
  const { settings } = await getAutoDjPublicState();

  return (
    <AdminShell
      title="Auto DJ"
      description="Record live sets, upload MP4s and choose what plays between broadcasts."
    >
      <AutoDjControlPanel settings={settings} />
    </AdminShell>
  );
}
