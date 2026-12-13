"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CheckCheck, LoaderCircle, RefreshCw, Search, Star, Target, X } from "lucide-react";
import type { PublicChatPresenceUserRow } from "@/app/chat/state";
import { maxSheepThrowRecipients, sheepThrowGroupCost } from "@/lib/chat/sheep-throw-batch-core";
import { sheepThrowSentEvent, type SheepThrowComposerData, type SheepThrowGroupReceipt } from "@/lib/chat/sheep-throw-compose";
import { formatSheepThrowCooldownLabel } from "@/lib/chat/sheep-throw-settings";

type MobileThrowPickerProps = {
  currentUserId: string;
  initialTargetUserId?: string;
  onClose: () => void;
  users: PublicChatPresenceUserRow[];
};

export function MobileThrowPicker({ currentUserId, initialTargetUserId, onClose, users }: MobileThrowPickerProps) {
  const [data, setData] = useState<SheepThrowComposerData | null>(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [query, setQuery] = useState("");
  const [spriteId, setSpriteId] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>(initialTargetUserId ? [initialTargetUserId] : []);
  const [cooldownRemaining, setCooldownRemaining] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const sendingRef = useRef(false);
  const pendingRef = useRef(false);

  const loadOptions = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/chat/sheep-throws/compose", { cache: "no-store", credentials: "same-origin", signal });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Throw options could not load.");
      if (signal?.aborted) return;
      const options = payload as SheepThrowComposerData;
      setData(options);
      setCooldownRemaining(options.remainingCooldownSeconds);
      setSpriteId((current) => options.sprites.some((sprite) => sprite.id === current) ? current : options.sprites[0]?.id ?? "");
      setSelectedIds((current) => current.filter((id) => options.users.some((user) => user.id === id && user.status === "online")));
    } catch (failure) {
      if (!signal?.aborted) setError(failure instanceof Error ? failure.message : "Throw options could not load.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  function refreshOptions() {
    setLoading(true);
    setError("");
    void loadOptions();
  }

  useEffect(() => {
    const controller = new AbortController();
    window.queueMicrotask(() => {
      if (!controller.signal.aborted) void loadOptions(controller.signal);
    });
    return () => controller.abort();
  }, [loadOptions]);

  useEffect(() => {
    const previouslyFocused = document.activeElement;
    dialogRef.current?.querySelector<HTMLButtonElement>("[data-throw-close]")?.focus();
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !pendingRef.current) {
        event.preventDefault();
        onClose();
      }
      if (event.key !== "Tab") return;
      const focusable = [...(dialogRef.current?.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), select:not(:disabled)") ?? [])]
        .filter((element) => element.getClientRects().length);
      const first = focusable[0];
      const last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      if (previouslyFocused instanceof HTMLElement && previouslyFocused.isConnected) previouslyFocused.focus();
    };
  }, [onClose]);

  useEffect(() => {
    if (cooldownRemaining <= 0) return;
    const timer = window.setInterval(() => setCooldownRemaining((current) => Math.max(0, current - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [cooldownRemaining]);

  useEffect(() => {
    if (!success) return;
    const timer = window.setTimeout(onClose, 1800);
    return () => window.clearTimeout(timer);
  }, [onClose, success]);

  useEffect(() => {
    function updatePresence(event: Event) {
      const detail = (event as CustomEvent<{ users?: PublicChatPresenceUserRow[] }>).detail;
      if (Array.isArray(detail?.users)) setData((current) => current ? { ...current, users: detail.users! } : current);
    }
    window.addEventListener("bouncecore:chat-presence", updatePresence);
    return () => window.removeEventListener("bouncecore:chat-presence", updatePresence);
  }, []);

  const onlineUsers = useMemo(() => (data?.users ?? users).filter((user) => user.id !== currentUserId && user.status === "online"), [currentUserId, data?.users, users]);
  const selectedOnlineIds = selectedIds.filter((id) => onlineUsers.some((user) => user.id === id));
  const filteredUsers = onlineUsers.filter((user) => user.displayName.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const costStars = sheepThrowGroupCost(selectedOnlineIds.length, data?.settings.costStars ?? 0, data?.freeThrowAvailable ?? false);
  const disabledReason = !data?.settings.enabled ? "Throwing is currently disabled."
    : cooldownRemaining > 0 ? `Ready in ${formatSheepThrowCooldownLabel(cooldownRemaining)}`
      : costStars > data.balance ? "Not enough stars for everyone selected."
        : !selectedOnlineIds.length ? "Select at least one online recipient." : "";

  function toggleRecipient(userId: string) {
    setSelectedIds((current) => current.includes(userId) ? current.filter((id) => id !== userId) : [...selectedOnlineIds, userId].slice(0, maxSheepThrowRecipients));
  }

  function toggleVisibleRecipients() {
    const ids = filteredUsers.map((user) => user.id);
    setSelectedIds((current) => ids.every((id) => current.includes(id))
      ? current.filter((id) => !ids.includes(id))
      : [...new Set([...selectedOnlineIds, ...ids])].slice(0, maxSheepThrowRecipients));
  }

  async function sendThrow() {
    if (sendingRef.current || disabledReason || !spriteId || loading || success) return;
    sendingRef.current = true;
    pendingRef.current = true;
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/chat/sheep-throws/compose", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ spriteId, targetUserIds: selectedOnlineIds })
      });
      const payload = await response.json();
      if (!response.ok || payload.status !== "success") throw new Error(payload.error || "Your throw could not be sent.");
      const receipt = payload.receipt as SheepThrowGroupReceipt;
      window.dispatchEvent(new CustomEvent(sheepThrowSentEvent, { detail: receipt }));
      setSuccess(`Thrown at ${receipt.recipientCount} ${receipt.recipientCount === 1 ? "person" : "people"} for ${receipt.costStars.toLocaleString("en-GB")} stars.`);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Your throw could not be sent.");
    } finally {
      sendingRef.current = false;
      pendingRef.current = false;
      setPending(false);
    }
  }

  return createPortal(
    <div
      className="grid place-items-center overflow-y-auto overscroll-contain bg-black/75 p-3"
      data-mobile-throw-picker
      onClick={(event) => { if (event.target === event.currentTarget && !pending) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 95 }}
    >
      <div aria-labelledby="mobile-throw-title" aria-modal="true" className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-sm flex-col overflow-y-auto rounded-md border border-bc-line bg-bc-void p-3 text-white shadow-2xl" ref={dialogRef} role="dialog">
        <div className="flex shrink-0 items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-black" id="mobile-throw-title"><Target aria-hidden="true" className="h-4 w-4 text-bc-pink" /> Throw</h2>
          <button aria-label="Close throw picker" className="bc-focus-ring grid h-8 w-8 place-items-center rounded border border-bc-line bg-bc-panel" data-throw-close disabled={pending} onClick={onClose} type="button"><X aria-hidden="true" className="h-4 w-4" /></button>
        </div>
        {loading ? <p className="my-4 flex items-center gap-2 text-sm text-bc-muted" role="status"><LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" /> Loading throw options...</p> : null}
        {data ? <>
          <label className="mt-3 block shrink-0 text-xs font-semibold text-bc-muted">What to throw
            <select className="mt-1 h-9 w-full rounded border border-bc-line bg-bc-panel px-2 text-sm text-white" disabled={pending || Boolean(success)} onChange={(event) => setSpriteId(event.target.value)} value={spriteId}>
              {data.sprites.map((sprite) => <option key={sprite.id} value={sprite.id}>{sprite.label}</option>)}
            </select>
          </label>
          <div className="mt-3 flex shrink-0 items-center justify-between gap-2 text-xs">
            <p className="font-semibold">Recipients <span className="text-bc-muted">({selectedOnlineIds.length}/{onlineUsers.length})</span></p>
            <div className="flex gap-1">
              <button aria-label="Select or clear visible recipients" className="bc-focus-ring grid h-8 w-8 place-items-center rounded border border-bc-line bg-bc-panel" disabled={pending || !filteredUsers.length || Boolean(success)} onClick={toggleVisibleRecipients} title="Select or clear visible recipients" type="button"><CheckCheck aria-hidden="true" className="h-4 w-4" /></button>
              <button aria-label="Refresh online recipients and balance" className="bc-focus-ring grid h-8 w-8 place-items-center rounded border border-bc-line bg-bc-panel" disabled={pending || loading || Boolean(success)} onClick={refreshOptions} title="Refresh online recipients and balance" type="button"><RefreshCw aria-hidden="true" className="h-3.5 w-3.5" /></button>
            </div>
          </div>
          <label className="relative mt-2 block shrink-0">
            <Search aria-hidden="true" className="pointer-events-none absolute left-2 top-2.5 h-3.5 w-3.5 text-bc-muted" />
            <input aria-label="Search online recipients" className="h-9 w-full rounded border border-bc-line bg-bc-panel pl-7 pr-2 text-sm text-white" onChange={(event) => setQuery(event.target.value)} placeholder="Find someone" type="search" value={query} />
          </label>
          <div className="mt-2 min-h-20 max-h-[32dvh] flex-1 overflow-y-auto overscroll-contain" data-throw-recipient-list>
            {filteredUsers.map((user) => <label className="flex min-h-10 cursor-pointer items-center gap-2 border-b border-bc-line/60 px-1 py-2 text-sm" key={user.id}>
              <input checked={selectedOnlineIds.includes(user.id)} className="h-4 w-4 shrink-0 accent-bc-electric" disabled={pending || Boolean(success) || (!selectedOnlineIds.includes(user.id) && selectedOnlineIds.length >= maxSheepThrowRecipients)} onChange={() => toggleRecipient(user.id)} type="checkbox" />
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-bc-acid" />
              <span className="min-w-0 flex-1 truncate">{user.displayName}</span>
            </label>)}
            {!filteredUsers.length ? <p className="py-4 text-center text-xs text-bc-muted">{onlineUsers.length ? "No matching users." : "No other active users right now."}</p> : null}
          </div>
          <div className="mt-3 shrink-0 border-t border-bc-line pt-2 text-xs">
            <div className="flex flex-wrap justify-between gap-2"><span className="text-bc-muted">Balance: {data.balance.toLocaleString("en-GB")} stars</span><span className="inline-flex items-center gap-1 font-black text-bc-acid"><Star aria-hidden="true" className="h-3.5 w-3.5" /> Total: {costStars.toLocaleString("en-GB")}</span></div>
            <p className="mt-1 text-bc-muted">{data.freeThrowAvailable ? "One free livestream throw included." : `${data.settings.costStars.toLocaleString("en-GB")} stars per recipient.`}</p>
          </div>
          {disabledReason && !success ? <p className="mt-2 text-xs text-bc-muted" role="status">{disabledReason}</p> : null}
          <button className="bc-focus-ring mt-3 inline-flex min-h-9 shrink-0 items-center justify-center gap-2 rounded bg-bc-electric px-3 text-sm font-black text-black disabled:opacity-50" disabled={loading || pending || Boolean(disabledReason) || Boolean(success) || !spriteId} onClick={() => void sendThrow()} type="button">
            {pending ? <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" /> : <Target aria-hidden="true" className="h-4 w-4" />} Throw at {selectedOnlineIds.length} {selectedOnlineIds.length === 1 ? "person" : "people"}
          </button>
        </> : null}
        {error ? <p className="mt-2 text-xs text-bc-pink" role="alert">{error}</p> : null}
        {!loading && !data ? <button className="bc-focus-ring mt-3 inline-flex min-h-9 items-center justify-center gap-2 rounded border border-bc-line text-sm" onClick={refreshOptions} type="button"><RefreshCw aria-hidden="true" className="h-4 w-4" /> Retry</button> : null}
        {success ? <p className="mt-2 text-xs text-bc-acid" role="status">{success}</p> : null}
      </div>
    </div>,
    document.body
  );
}
