"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";
import { ArrowDown, ArrowUp, Disc3, Trash2, Upload } from "lucide-react";
import { adminStreamAction } from "@/app/admin/stream/actions";
import {
  initialAdminStreamActionState,
  type AdminAutoDjSettingsRow,
  type AdminStreamActionState
} from "@/app/admin/stream/state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { uploadAdminMedia } from "@/lib/media/admin-upload-client";

type AutoDjControlPanelProps = {
  settings: AdminAutoDjSettingsRow;
};

function itemDate(value: string) {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/London"
  }).format(new Date(value));
}

export function AutoDjControlPanel({ settings }: AutoDjControlPanelProps) {
  const [state, formAction, pending] = useActionState<AdminStreamActionState, FormData>(
    adminStreamAction,
    initialAdminStreamActionState
  );
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [uploadError, setUploadError] = useState("");
  const busy = pending || uploading;
  const liveRecordings = settings.items.filter((item) => item.source === "live").length;
  const manualVideos = settings.items.filter((item) => item.source === "upload").length;

  async function addVideo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = data.get("videoFile");

    if (!(file instanceof File) || !file.size) {
      setUploadError("Choose an MP4 video to upload.");
      return;
    }

    setUploading(true);
    setProgress(0);
    setUploadError("");

    try {
      const fileUrl = await uploadAdminMedia("auto-dj-video", file, setProgress);
      const actionData = new FormData();
      actionData.set("intent", "add-auto-dj-upload");
      actionData.set("fileUrl", fileUrl);
      actionData.set("title", String(data.get("title") ?? "").trim() || file.name.replace(/\.mp4$/i, ""));
      form.reset();
      startTransition(() => formAction(actionData));
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "Auto DJ video upload failed.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <section className="rounded-md border border-bc-line bg-bc-panel p-5" data-auto-dj-control-panel>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Badge tone={settings.enabled ? "acid" : "muted"}>Auto DJ</Badge>
          <h3 className="mt-4 text-2xl font-black">Offline programme playlist</h3>
          <p className="mt-2 max-w-3xl text-sm text-bc-muted">
            Live video always takes priority. When the primary livestream ends, the HLS output rotates through enabled uploads and
            retained live replays. Only live recordings are automatically limited to the newest five.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge tone="cyan">{manualVideos} uploads</Badge>
          <Badge tone="pink">{liveRecordings}/5 live replays</Badge>
        </div>
      </div>

      {state.message ? (
        <div
          className={`mt-5 rounded-md border p-3 text-sm ${
            state.status === "error"
              ? "border-bc-pink/30 bg-bc-pink/10 text-bc-pink"
              : "border-bc-acid/30 bg-bc-acid/10 text-bc-acid"
          }`}
        >
          {state.message}
        </div>
      ) : null}

      {uploadError ? (
        <div className="mt-5 rounded-md border border-bc-pink/30 bg-bc-pink/10 p-3 text-sm text-bc-pink">
          {uploadError}
        </div>
      ) : null}

      <form action={formAction} className="mt-5 grid gap-3 rounded-md border border-bc-line bg-bc-ink p-4 lg:grid-cols-[1fr_1fr_auto]">
        <input name="intent" type="hidden" value="update-auto-dj" />
        <label className="flex items-start gap-3 text-sm text-white">
          <input className="mt-0.5 h-4 w-4 accent-bc-electric" defaultChecked={settings.enabled} name="enabled" type="checkbox" />
          <span>
            <span className="block font-semibold">Play Auto DJ while offline</span>
            <span className="mt-1 block text-bc-muted">Expose the programme HLS feed whenever no live ingest is active.</span>
          </span>
        </label>
        <label className="flex items-start gap-3 text-sm text-white">
          <input
            className="mt-0.5 h-4 w-4 accent-bc-electric"
            defaultChecked={settings.recordLiveSets}
            name="recordLiveSets"
            type="checkbox"
          />
          <span>
            <span className="block font-semibold">Record completed live sets</span>
            <span className="mt-1 block text-bc-muted">Keep the newest five MP4 recordings and rotate out only the oldest replay.</span>
          </span>
        </label>
        <Button disabled={busy} type="submit">
          Save Auto DJ
        </Button>
      </form>

      <form className="mt-5 grid gap-3 rounded-md border border-bc-line p-4 lg:grid-cols-[1fr_1fr_auto]" onSubmit={addVideo}>
        <label className="text-xs font-semibold uppercase text-bc-muted">
          Playlist title
          <input
            className="mt-2 min-h-10 w-full rounded-md border border-bc-line bg-bc-ink px-3 py-2 text-sm normal-case text-white"
            maxLength={120}
            name="title"
            placeholder="Saturday warm-up mix"
          />
        </label>
        <label className="text-xs font-semibold uppercase text-bc-muted">
          MP4 video with audio
          <input
            accept="video/mp4,.mp4"
            className="mt-2 block min-h-10 w-full rounded-md border border-bc-line bg-bc-ink px-3 py-2 text-sm normal-case text-white file:mr-3 file:rounded file:border-0 file:bg-bc-electric file:px-3 file:py-1 file:font-semibold file:text-bc-void"
            disabled={busy}
            name="videoFile"
            required
            type="file"
          />
        </label>
        <Button className="self-end" disabled={busy} type="submit">
          <Upload className="h-4 w-4" aria-hidden="true" />
          {uploading ? `Uploading ${progress}%` : "Upload and add"}
        </Button>
      </form>

      <div className="mt-5 space-y-3">
        {settings.items.map((item, index) => (
          <article
            className="flex flex-wrap items-center justify-between gap-4 rounded-md border border-bc-line bg-bc-ink p-4"
            key={item.id}
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Disc3 className={`h-4 w-4 ${item.enabled ? "text-bc-acid" : "text-bc-muted"}`} aria-hidden="true" />
                <h4 className="truncate font-black text-white">{item.title}</h4>
                <Badge tone={item.source === "live" ? "pink" : "cyan"}>{item.source === "live" ? "Live replay" : "Upload"}</Badge>
                {!item.enabled ? <Badge tone="muted">Disabled</Badge> : null}
                {settings.currentItemId === item.id ? <Badge tone="acid">Playing</Badge> : null}
              </div>
              <p className="mt-1 text-xs text-bc-muted">Added {itemDate(item.createdAt)}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <form action={formAction}>
                <input name="intent" type="hidden" value="update-auto-dj-item" />
                <input name="itemId" type="hidden" value={item.id} />
                <input name="itemAction" type="hidden" value="move-up" />
                <Button aria-label={`Move ${item.title} up`} disabled={busy || index === 0} size="sm" type="submit" variant="ghost">
                  <ArrowUp className="h-4 w-4" aria-hidden="true" />
                </Button>
              </form>
              <form action={formAction}>
                <input name="intent" type="hidden" value="update-auto-dj-item" />
                <input name="itemId" type="hidden" value={item.id} />
                <input name="itemAction" type="hidden" value="move-down" />
                <Button
                  aria-label={`Move ${item.title} down`}
                  disabled={busy || index === settings.items.length - 1}
                  size="sm"
                  type="submit"
                  variant="ghost"
                >
                  <ArrowDown className="h-4 w-4" aria-hidden="true" />
                </Button>
              </form>
              <form action={formAction}>
                <input name="intent" type="hidden" value="update-auto-dj-item" />
                <input name="itemId" type="hidden" value={item.id} />
                <input name="itemAction" type="hidden" value={item.enabled ? "disable" : "enable"} />
                <Button disabled={busy} size="sm" type="submit" variant="ghost">
                  {item.enabled ? "Disable" : "Enable"}
                </Button>
              </form>
              <form
                action={formAction}
                onSubmit={(event) => {
                  if (!window.confirm(`Delete “${item.title}” and its MP4 file?`)) {
                    event.preventDefault();
                  }
                }}
              >
                <input name="intent" type="hidden" value="update-auto-dj-item" />
                <input name="itemId" type="hidden" value={item.id} />
                <input name="itemAction" type="hidden" value="delete" />
                <Button aria-label={`Delete ${item.title}`} disabled={busy} size="sm" type="submit" variant="ghost">
                  <Trash2 className="h-4 w-4 text-bc-pink" aria-hidden="true" />
                </Button>
              </form>
            </div>
          </article>
        ))}

        {!settings.items.length ? (
          <div className="rounded-md border border-dashed border-bc-line p-6 text-center text-sm text-bc-muted">
            The playlist is empty. Upload an MP4, or enable live-set recording and complete a stream.
          </div>
        ) : null}
      </div>
    </section>
  );
}
