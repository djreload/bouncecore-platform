"use client";

import { useState } from "react";
import { Share2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { AdminRestreamSettingsRow } from "@/app/admin/stream/state";

type ManualRestreamOutputsProps = {
  formAction: (formData: FormData) => void;
  pending: boolean;
  targets: AdminRestreamSettingsRow[];
};

function DestinationForm({
  formAction,
  pending,
  target
}: Omit<ManualRestreamOutputsProps, "targets"> & { target: AdminRestreamSettingsRow }) {
  const [enabled, setEnabled] = useState(target.enabled);
  const provider = target.slot === "primary" ? "YouTube" : "Facebook";
  const defaultServerUrl = target.slot === "primary"
    ? "rtmps://a.rtmps.youtube.com/live2"
    : "rtmps://live-api-s.facebook.com:443/rtmp/";

  return (
    <div className="py-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h4 className="text-lg font-black">Destination {target.slot === "primary" ? "1" : "2"}: {provider}</h4>
        <div className="flex flex-wrap gap-2">
          <Badge tone={target.enabled ? "acid" : "muted"}>{target.enabled ? "Enabled" : "Disabled"}</Badge>
          <Badge tone={target.streamKeyConfigured ? "acid" : "amber"}>
            {target.streamKeyConfigured ? "Stream key saved" : "Stream key needed"}
          </Badge>
          {target.targetHost ? <Badge tone="muted">{target.targetHost}</Badge> : null}
        </div>
      </div>

      <form action={formAction} className="mt-4 space-y-4">
        <input name="intent" type="hidden" value="update-restream" />
        <input name="targetSlot" type="hidden" value={target.slot} />
        <input name="label" type="hidden" value={provider} />
        <div className="grid gap-4 lg:grid-cols-2">
          <label className="text-xs font-semibold uppercase text-bc-muted">
            {provider} server URL
            <input
              autoCapitalize="none"
              autoComplete="off"
              className="mt-2 min-h-10 w-full rounded-md border border-bc-line bg-bc-ink px-3 py-2 text-sm text-white"
              defaultValue={target.serverUrl || defaultServerUrl}
              name="serverUrl"
              placeholder={defaultServerUrl}
              required={enabled}
              spellCheck={false}
              type="url"
            />
            <span className="mt-1 block normal-case text-bc-muted">
              Copy the server URL from {provider} Live. Use RTMPS for an encrypted connection; enter the key separately.
            </span>
          </label>
          <label className="text-xs font-semibold uppercase text-bc-muted">
            {provider} stream key
            <input
              autoCapitalize="none"
              autoComplete="new-password"
              className="mt-2 min-h-10 w-full rounded-md border border-bc-line bg-bc-ink px-3 py-2 text-sm text-white"
              name="streamKey"
              placeholder={target.streamKeyConfigured ? "Saved - leave blank to keep" : `Paste ${provider} stream key`}
              required={enabled && !target.streamKeyConfigured}
              spellCheck={false}
              type="password"
            />
            <span className="mt-1 block normal-case text-bc-muted">
              Hidden after saving. Leave blank to keep the saved key, or enter a replacement.
            </span>
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-4">
          <label className="inline-flex items-center gap-2 text-sm text-bc-muted">
            <input checked={enabled} name="enabled" onChange={(event) => setEnabled(event.target.checked)} type="checkbox" />
            Enable {provider} destination
          </label>
          <label className="inline-flex items-center gap-2 text-sm text-bc-muted">
            <input name="clearStreamKey" type="checkbox" />
            Clear saved key
          </label>
          <Button disabled={pending} type="submit" variant="primary">
            <Share2 className="h-4 w-4" aria-hidden="true" />
            Save {provider}
          </Button>
        </div>
      </form>
      <details className="mt-4 text-sm text-bc-muted">
        <summary className="cursor-pointer font-semibold text-white">Where to get the {provider} URL and key</summary>
        <ol className="mt-3 list-decimal space-y-2 pl-5">
          <li>
            {target.slot === "primary" ? (
              <>Open <a className="text-bc-electric underline" href="https://studio.youtube.com/" rel="noreferrer" target="_blank">YouTube Studio</a>, select Create, Go live, then Stream.</>
            ) : (
              <>Open <a className="text-bc-electric underline" href="https://www.facebook.com/live/producer/" rel="noreferrer" target="_blank">Facebook Live Producer</a> for the intended Page or profile and select streaming software.</>
            )}
          </li>
          <li>Set the broadcast title, description, audience, and visibility on {provider}.</li>
          <li>Copy the server URL and stream key into the separate fields above, enable this destination, and save.</li>
          <li>
            Bouncecore relays the primary DJ feed whenever it is live, including when you save during a stream.
            Enable automatic start on {provider} if available; otherwise press Go live there after the preview appears.
          </li>
        </ol>
      </details>
    </div>
  );
}

export function ManualRestreamOutputs({ formAction, pending, targets }: ManualRestreamOutputsProps) {
  return (
    <section className="rounded-md border border-bc-line bg-bc-panel p-5" data-manual-restream-outputs>
      <Badge tone={targets.some((target) => target.enabled) ? "acid" : "muted"}>
        {targets.filter((target) => target.enabled).length} of 2 outputs enabled
      </Badge>
      <h3 className="mt-4 text-2xl font-black">External restream outputs</h3>
      <p className="mt-2 max-w-3xl text-sm text-bc-muted">
        Send the primary DJ feed to YouTube and Facebook using their server URLs and stream keys.
        Both outputs follow DJ handovers automatically. Each destination runs independently.
      </p>
      <div className="mt-5 divide-y divide-bc-line border-y border-bc-line">
        {targets.map((target) => <DestinationForm formAction={formAction} key={target.slot} pending={pending} target={target} />)}
      </div>
    </section>
  );
}
