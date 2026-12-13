import { AdminShell } from "@/components/layout/admin-shell";
import { AdminStreamControlPanel } from "@/app/admin/stream/stream-control-panel";
import type {
  AdminRestreamSettingsRow,
  AdminAutoDjSettingsRow,
  AdminStreamChannelRow,
  AdminStreamPlaybackSettingsRow,
  AdminStreamProfileRow
} from "@/app/admin/stream/state";
import { requireUserPermission } from "@/lib/auth/guards";
import { getAdminStreamControlData } from "@/lib/stream/stream-channel-service";

export const dynamic = "force-dynamic";

type AdminStreamPageProps = {
  searchParams?: Promise<{ repair?: string }>;
};

function repairFilter(value: string | undefined) {
  return value === "missing-offline-image" ? value : null;
}

export default async function AdminStreamPage({ searchParams }: AdminStreamPageProps) {
  await requireUserPermission("stream.dashboard");
  const params = searchParams ? await searchParams : {};
  const {
    autoDjSettings,
    channels,
    playbackSettings,
    provider,
    restreamSettings,
    streamProfiles
  } = await getAdminStreamControlData();
  const channelRows: AdminStreamChannelRow[] = channels.map((channel) => ({
    id: channel.id,
    slug: channel.slug,
    title: channel.title,
    status: channel.status,
    playbackUrl: channel.playbackUrl,
    offlineImageUrl: channel.offlineImageUrl,
    streamProfile: channel.streamProfile,
    streamKeys: channel.streamKeys,
    sessions: channel.sessions,
    events: channel.events
  }));
  const profileRows: AdminStreamProfileRow[] = streamProfiles;
  const restreamSettingsRows: AdminRestreamSettingsRow[] = restreamSettings;
  const playbackSettingsRow: AdminStreamPlaybackSettingsRow = playbackSettings;
  const autoDjSettingsRow: AdminAutoDjSettingsRow = autoDjSettings;

  return (
    <AdminShell
      title="Stream dashboard"
      description="Database-backed live channel control, public playback status, and stream-provider boundary visibility."
    >
      <AdminStreamControlPanel
        autoDjSettings={autoDjSettingsRow}
        channels={channelRows}
        playbackSettings={playbackSettingsRow}
        provider={provider}
        repairFilter={repairFilter(params.repair)}
        restreamSettings={restreamSettingsRows}
        streamProfiles={profileRows}
      />
    </AdminShell>
  );
}
