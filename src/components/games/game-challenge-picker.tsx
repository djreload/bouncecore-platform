"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Gamepad2, LoaderCircle, RefreshCw, Search, X } from "lucide-react";
import type { PublicChatPresenceUserRow } from "@/app/chat/state";
import { Button, ButtonLink } from "@/components/ui/button";
import { challengeGames, challengesChangedEvent, type ChallengeGameId } from "@/lib/games/challenge-core";

export type GamePickerSelection = { roomId?: string; targetUserId?: string; gameId?: ChallengeGameId };
type PickerData = { roomId: string; currentUserId: string; users: PublicChatPresenceUserRow[]; games: Array<{ id: ChallengeGameId; name: string; costStars: number; disabledReason: string | null }> };

export function GameChallengePicker({ selection, onClose }: { selection: GamePickerSelection; onClose: () => void }) {
  const [data, setData] = useState<PickerData | null>(null);
  const [gameId, setGameId] = useState<ChallengeGameId>(selection.gameId ?? "rock-paper-scissors");
  const [target, setTarget] = useState(selection.targetUserId ?? "");
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [success, setSuccess] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const response = await fetch(`/api/games/challenges?compose=1${selection.roomId ? `&roomId=${encodeURIComponent(selection.roomId)}` : ""}`, { cache: "no-store", signal: controller.signal });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error ?? "Could not load opponents.");
        if (!Array.isArray(payload.users) || !Array.isArray(payload.games) || typeof payload.currentUserId !== "string") throw new Error("Game options are unavailable. Please sign in again.");
        if (!controller.signal.aborted) { setData(payload); setError(""); }
      } catch (failure) { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Could not load opponents."); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    }, 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [selection.roomId, refresh]);
  useEffect(() => {
    const previous = document.activeElement;
    dialog.current?.querySelector<HTMLButtonElement>("[data-challenge-close]")?.focus();
    function key(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy.current) { event.preventDefault(); onClose(); }
      if (event.key !== "Tab") return;
      const controls = [...(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), a[href]') ?? [])].filter((element) => element.getClientRects().length);
      const first = controls[0], last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, [onClose]);
  useEffect(() => {
    if (!success) return;
    const timer = setTimeout(onClose, 1500);
    return () => clearTimeout(timer);
  }, [success, onClose]);
  useEffect(() => {
    function presence(event: Event) {
      const users = (event as CustomEvent<{ users?: PublicChatPresenceUserRow[] }>).detail?.users;
      if (users) setData((current) => current ? { ...current, users: users.filter((person) => person.status === "online" && person.id !== current.currentUserId) } : current);
    }
    window.addEventListener("bouncecore:chat-presence", presence);
    return () => window.removeEventListener("bouncecore:chat-presence", presence);
  }, []);
  const selected = data?.games.find((game) => game.id === gameId);
  const opponent = data?.users.find((user) => user.id === target && user.status === "online");
  async function send() {
    if (busy.current || !data || !selected || selected.disabledReason || !opponent) return;
    busy.current = true; setPending(true); setError("");
    try {
      const response = await fetch("/api/games/challenges", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "create", gameId, targetUserId: target, roomId: data.roomId }) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Challenge could not be sent.");
      setSuccess(true); window.dispatchEvent(new Event(challengesChangedEvent));
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Challenge could not be sent."); }
    finally { busy.current = false; setPending(false); }
  }
  return createPortal(<div className="grid place-items-center overflow-y-auto bg-black/75 p-3 backdrop-blur-sm" style={{ position: "fixed", inset: 0, zIndex: 105 }} onClick={(event) => { if (event.target === event.currentTarget && !busy.current) onClose(); }}>
    <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="game-picker-title" className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-md flex-col overflow-y-auto rounded-md border border-bc-line bg-bc-void p-4 text-white shadow-2xl">
      <div className="flex items-center justify-between gap-2"><h2 id="game-picker-title" className="flex items-center gap-2 text-lg font-black"><Gamepad2 className="h-5 w-5 text-bc-electric" aria-hidden="true" />Challenge player</h2><button data-challenge-close aria-label="Close challenge picker" className="bc-focus-ring grid h-8 w-8 place-items-center rounded border border-bc-line" disabled={pending} onClick={onClose} type="button"><X className="h-4 w-4" aria-hidden="true" /></button></div>
      <fieldset className="mt-4 min-w-0" disabled={pending || success}><legend className="text-xs font-semibold text-bc-muted">Choose a game</legend><div className="mt-2 grid grid-cols-2 gap-2">{challengeGames.map((game) => <button key={game.id} aria-pressed={gameId === game.id} className={`bc-focus-ring overflow-hidden rounded-md border text-left ${gameId === game.id ? "border-bc-electric bg-bc-electric/10" : "border-bc-line bg-bc-panel"}`} onClick={() => setGameId(game.id)} type="button"><Image alt="" src={game.image} width={320} height={160} className="aspect-[2/1] w-full object-cover" /><span className="block min-h-12 px-2 py-2 text-xs font-bold">{game.name}</span></button>)}</div></fieldset>
      <div className="mt-3 min-h-10 text-xs text-bc-muted"><p>{challengeGames.find((game) => game.id === gameId)?.description}</p><p className="mt-1 font-semibold text-bc-acid">{selected ? selected.costStars ? `${selected.costStars} stars to challenge; accepting is free.` : "Free to play" : ""}</p></div>
      <div className="mt-3 flex items-center justify-between"><span className="text-xs font-semibold">Choose one online opponent</span><button aria-label="Refresh opponents" title="Refresh opponents" className="bc-focus-ring grid h-8 w-8 place-items-center rounded border border-bc-line" disabled={loading || pending} onClick={() => setRefresh((value) => value + 1)} type="button"><RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /></button></div>
      <label className="relative mt-2"><Search className="pointer-events-none absolute left-2 top-2.5 h-4 w-4 text-bc-muted" aria-hidden="true" /><input aria-label="Search online opponents" className="h-9 w-full rounded border border-bc-line bg-bc-panel pl-8 pr-2 text-sm" onChange={(event) => setQuery(event.target.value)} placeholder="Find a player" type="search" value={query} /></label>
      <fieldset className="mt-2 min-h-16 max-h-[27dvh] overflow-y-auto" disabled={pending || success}><legend className="sr-only">Online opponents</legend>{data?.users.filter((user) => user.status === "online" && user.displayName.toLowerCase().includes(query.trim().toLowerCase())).map((user) => <label key={user.id} className="flex min-h-10 cursor-pointer items-center gap-2 border-b border-bc-line/60 px-1 text-sm"><input type="radio" name="challenge-opponent" checked={target === user.id} onChange={() => setTarget(user.id)} className="accent-bc-electric" /><span className="h-1.5 w-1.5 rounded-full bg-bc-acid" /><span className="min-w-0 truncate">{user.displayName}</span></label>)}</fieldset>
      {loading ? <p role="status" className="mt-2 flex items-center gap-2 text-xs text-bc-muted"><LoaderCircle className="h-3.5 w-3.5 animate-spin" />Loading opponents...</p> : data && !data.users.length ? <p className="my-2 text-sm text-bc-muted">No other active players. Invite someone to the live room.</p> : null}
      {error ? <p role="alert" className="mt-2 text-sm text-bc-pink">{error}</p> : null}
      {selected?.disabledReason ? <p role="status" className="mt-2 text-xs text-bc-amber">{selected.disabledReason}</p> : null}
      {success ? <p role="status" className="mt-3 text-sm text-bc-acid">Challenge sent to {opponent?.displayName}.</p> : <Button className="mt-3 w-full shrink-0" disabled={loading || pending || !opponent || Boolean(selected?.disabledReason)} onClick={() => void send()} type="button"><Gamepad2 className="h-4 w-4" aria-hidden="true" />{pending ? "Sending..." : "Send challenge"}</Button>}
      {!data && !loading ? <ButtonLink className="mt-2" href="/auth/login" size="sm">Sign in</ButtonLink> : null}
    </div>
  </div>, document.body);
}
