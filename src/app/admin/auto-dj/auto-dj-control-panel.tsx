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
  presenters: { id: string; displayName: string; profile: { slug: string } | null }[];
};

function itemDate(value: string) {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/London"
  }).format(new Date(value));
}

export function AutoDjControlPanel({ settings, presenters }: AutoDjControlPanelProps) {
  const [state, formAction, pending] = useActionState<AdminStreamActionState, FormData>(
    adminStreamAction,
    initialAdminStreamActionState
  );
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [uploadError, setUploadError] = useState("");
  const [playback, setPlayback] = useState(settings.enabled);
  const [recording, setRecording] = useState(settings.recordLiveSets);
  const [selected, setSelected] = useState(() => new Set(settings.recordingUserIds));
  const [query, setQuery] = useState("");
  const filter = query.trim().toLowerCase();
  const selectedCount = presenters.filter(({ id }) => selected.has(id)).length;
  const matches = presenters.filter(({ displayName, profile }) =>
    `${displayName} ${profile?.slug ?? ""}`.toLowerCase().includes(filter)
  );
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
          <Badge tone={settings.enabled ? "acid" : "muted"}>{settings.enabled ? "Playback enabled" : "Playback off"}</Badge>
          <h2 className="mt-4 text-2xl font-black">Replay playlist</h2>
          <p className="mt-2 max-w-3xl text-sm text-bc-muted">
            Auto DJ cycles through enabled videos in order. Viewers see a Replay badge until the picture and sound
            fade into the next live set. Uploaded MP4s stay in the playlist until you delete them.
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

      <form action={formAction} className="mt-5 grid gap-5 rounded-md border border-bc-line bg-bc-ink p-4 lg:grid-cols-2">
        <input name="intent" type="hidden" value="update-auto-dj" />
        <label className="flex items-start gap-3 text-sm text-white">
          <input className="mt-0.5 h-4 w-4 accent-bc-electric" checked={playback} onChange={(event) => setPlayback(event.target.checked)} name="enabled" type="checkbox" />
          <span>
            <span className="block font-semibold">Play Auto DJ while offline</span>
            <span className="mt-1 block text-bc-muted">Play the playlist whenever no DJ is live.</span>
          </span>
        </label>
        <label className="flex items-start gap-3 text-sm text-white">
          <input
            className="mt-0.5 h-4 w-4 accent-bc-electric"
            checked={recording}
            onChange={(event) => setRecording(event.target.checked)}
            name="recordLiveSets"
            type="checkbox"
          />
          <span>
            <span className="block font-semibold">Record completed live sets</span>
            <span className="mt-1 block text-bc-muted">Keep the newest five MP4 recordings and rotate out only the oldest replay.</span>
          </span>
        </label>
        <fieldset className="min-w-0 border-t border-bc-line pt-3 lg:col-span-2">
          <legend className="pr-3 text-sm font-bold text-white">DJs to record</legend>
          <p className="text-sm text-bc-muted">
            Only checked DJs are recorded when they go on air. New DJs start unchecked.
            Unchecking a DJ and saving discards their current recording. Existing replays stay in the playlist.
          </p>
          <div className="my-3 flex flex-wrap items-center gap-2">
            <input
              aria-label="Find a DJ"
              className="min-h-9 w-full rounded-md border border-bc-line bg-bc-panel px-3 text-sm text-white sm:w-56"
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Find a DJ"
              type="search"
              value={query}
            />
            <Button disabled={busy || !presenters.length} onClick={() => setSelected(new Set(presenters.map(({ id }) => id)))} size="sm" type="button" variant="ghost">
              Select all DJs
            </Button>
            <Button disabled={busy || !selectedCount} onClick={() => setSelected(new Set())} size="sm" type="button" variant="ghost">
              Clear all
            </Button>
            <span className="ml-auto text-xs text-bc-muted" aria-live="polite">{selectedCount} of {presenters.length} selected</span>
          </div>
          {/* A search must never change which accounts are submitted. */}
          {presenters.filter(({ id }) => selected.has(id)).map(({ id }) => (
            <input key={id} name="recordingUserId" type="hidden" value={id} />
          ))}
          <div className="grid max-h-72 gap-2 overflow-y-auto sm:grid-cols-2 xl:grid-cols-3">
            {matches.map((dj) => (
              <label key={dj.id} className="flex min-w-0 cursor-pointer items-center gap-3 rounded-md border border-bc-line bg-bc-panel px-3 py-2 text-sm hover:border-bc-electric">
                <input
                  className="h-4 w-4 shrink-0 accent-bc-electric"
                  type="checkbox"
                  checked={selected.has(dj.id)}
                  disabled={busy}
                  onChange={(event) => {
                    const next = new Set(selected);
                    if (event.target.checked) next.add(dj.id);
                    else next.delete(dj.id);
                    setSelected(next);
                  }}
                />
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-white">{dj.displayName}</span>
                  <span className="block truncate text-xs text-bc-muted">{dj.profile ? `@${dj.profile.slug}` : `Account …${dj.id.slice(-6)}`}</span>
                </span>
              </label>
            ))}
          </div>
          {!matches.length ? (
            <p className="text-sm text-bc-muted">{presenters.length ? "No matching DJs." : "DJs appear here when they have a stream key or the streamer role."}</p>
          ) : null}
        </fieldset>
        <div className="flex flex-wrap items-center justify-between gap-3 lg:col-span-2">
          <p className="text-sm text-bc-muted" aria-live="polite">
            {!recording ? "Recording is off." : !selectedCount ? "No DJs selected. No sets will be recorded." : "Recordings use the DJ’s name and UK start date and time."}
          </p>
          <Button disabled={busy} type="submit">Save Auto DJ</Button>
        </div>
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
