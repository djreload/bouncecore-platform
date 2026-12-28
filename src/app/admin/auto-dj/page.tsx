import { AutoDjControlPanel } from "@/app/admin/auto-dj/auto-dj-control-panel";
import { AdminShell } from "@/components/layout/admin-shell";
import { requireUserPermission } from "@/lib/auth/guards";
import { getAutoDjPresenters, getAutoDjPublicState } from "@/lib/stream/auto-dj-service";

export const dynamic = "force-dynamic";

export default async function AdminAutoDjPage() {
  await requireUserPermission("stream.settings.manage");
  const [{ settings }, presenters] = await Promise.all([getAutoDjPublicState(), getAutoDjPresenters()]);

  return (
    <AdminShell
      title="Auto DJ"
      description="Record live sets, upload MP4s and choose what plays between broadcasts."
    >
      <AutoDjControlPanel settings={settings} presenters={presenters} />
    </AdminShell>
  );
}
