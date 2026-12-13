"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Clock3, Flag, RefreshCw, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePerformancePreferences } from "@/components/performance/use-performance-preferences";
import { rpsChoices, rpsCountdownStep, rpsRules, type RpsChoice } from "@/lib/games/rps-core";
import type { RpsMatchView } from "@/lib/games/rps-service";
import { challengesChangedEvent } from "@/lib/games/challenge-core";

const choiceLabel = (choice: string | null) => choice ? choice[0].toUpperCase() + choice.slice(1) : "Hidden";
const countdown = (date: string | null, now: number) => date ? Math.max(0, Math.ceil((Date.parse(date) - now) / 1000)) : 0;

export function RpsGame({ initialMatch }: { initialMatch: RpsMatchView }) {
  const [match, setMatch] = useState(initialMatch);
  const [submittingChoice, setSubmittingChoice] = useState<{ round: number; choice: RpsChoice } | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [stay, setStay] = useState(false);
  const [now, setNow] = useState(Date.parse(initialMatch.serverTime));
  const offset = useRef(Date.parse(initialMatch.serverTime) - Date.now());
  const busy = useRef(false);
  const reading = useRef(false);
  const router = useRouter();
  const { effective } = usePerformancePreferences();
  const apply = useCallback((next: RpsMatchView) => {
    offset.current = Date.parse(next.serverTime) - Date.now();
    setNow(Date.parse(next.serverTime));
    setMatch((previous) => next.state.revision >= previous.state.revision ? next : previous);
  }, []);
  const refresh = useCallback(async (signal?: AbortSignal) => {
    if (document.visibilityState === "hidden" || reading.current) return;
    reading.current = true;
    try {
      const response = await fetch(`/api/games/rock-paper-scissors/${initialMatch.id}`, { cache: "no-store", signal });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Match could not reconnect.");
      if (!signal?.aborted) { apply(payload.match); setError(""); }
    } catch (failure) { if (!signal?.aborted) setError(failure instanceof Error ? failure.message : "Connection interrupted. Retrying..."); }
    finally { reading.current = false; }
  }, [apply, initialMatch.id]);
  useEffect(() => {
    if (!["pending", "active"].includes(match.status)) return;
    const controller = new AbortController();
    const awaitingOpponent = match.state.phase === "choosing" && Boolean(match.state.ownChoice);
    const timer = setInterval(() => void refresh(controller.signal), awaitingOpponent ? 250 : effective.realtimeUpdatesEnabled ? 1000 : 2500);
    function visible() { if (document.visibilityState === "visible") void refresh(controller.signal); }
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("online", visible);
    window.addEventListener("bouncecore:app-resume", visible);
    return () => { clearInterval(timer); controller.abort(); document.removeEventListener("visibilitychange", visible); window.removeEventListener("online", visible); window.removeEventListener("bouncecore:app-resume", visible); };
  }, [effective.realtimeUpdatesEnabled, refresh, match.status, match.state.phase, match.state.ownChoice]);
  useEffect(() => {
    if (match.status !== "active" || match.state.phase !== "countdown" || !match.state.countdownEndsAt) return;
    const controller = new AbortController();
    // Fetch at the server deadline so the short animation does not wait for a polling tick.
    function reveal() {
      if (reading.current) { timer = setTimeout(reveal, 50); return; }
      void refresh(controller.signal);
    }
    let timer = setTimeout(reveal, Math.max(0, Date.parse(match.state.countdownEndsAt) - Date.now() - offset.current) + 25);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [match.status, match.state.phase, match.state.countdownEndsAt, refresh]);
  useEffect(() => {
    if (!["pending", "active"].includes(match.status)) return;
    const timer = setInterval(() => { if (document.visibilityState !== "hidden") setNow(Date.now() + offset.current); }, match.state.phase === "countdown" ? 100 : 1000);
    return () => clearInterval(timer);
  }, [match.status, match.state.phase]);
  useEffect(() => {
    if (match.status !== "finished" || stay) return;
    window.dispatchEvent(new Event(challengesChangedEvent));
    const timer = setTimeout(() => router.push("/live"), 10_000);
    return () => clearTimeout(timer);
  }, [match.status, router, stay]);
  async function action(action: "choose" | "forfeit" | "accept" | "decline" | "cancel", choice?: RpsChoice) {
    if (busy.current) return;
    if (action === "choose" && (!choice || match.status !== "active" || match.state.phase !== "choosing" || match.state.ownChoice)) return;
    busy.current = true; setPending(true); setError("");
    if (choice) setSubmittingChoice({ round: match.state.round, choice });
    try {
      const invitation = ["accept", "decline", "cancel"].includes(action);
      const response = await fetch(invitation ? "/api/games/challenges" : `/api/games/rock-paper-scissors/${match.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(invitation ? { action, gameId: "rock-paper-scissors", id: match.id } : { action, round: match.state.round, choice: choice ?? null }) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Could not submit your choice.");
      if (payload.match) apply(payload.match); else await refresh();
      setConfirmLeave(false); window.dispatchEvent(new Event(challengesChangedEvent));
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not submit your choice."); }
    finally { busy.current = false; setPending(false); setSubmittingChoice(null); }
  }
  const state = match.state;
  const myIndex = match.playerIndex;
  const opponent = myIndex === 0 ? 1 : 0;
  const active = match.status === "active";
  const choosing = active && state.phase === "choosing";
  const counting = active && state.phase === "countdown";
  const countdownLeft = counting ? rpsCountdownStep(state.countdownEndsAt, now) : 0;
  const cue = ["Rock", "Paper", "Scissors"][Math.min(2, 3 - countdownLeft)];
  const revealed = state.phase === "reveal" || state.phase === "finished" ? state.rounds.at(-1) : null;
  const locked = Boolean(state.ownChoice);
  const selectedChoice = state.ownChoice ?? (submittingChoice?.round === state.round ? submittingChoice.choice : null);
  const result = state.winner === null ? "Match drawn" : state.winner === myIndex ? "You win!" : `${match.players[state.winner].displayName} wins`;
  return <main className="bc-rps-game mx-auto min-h-[calc(100dvh-65px)] w-full max-w-5xl px-3 py-5 text-white sm:px-6" data-rps-game>
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-bc-line pb-4"><div><h1 className="text-xl font-black sm:text-3xl">Rock, Paper, Scissors</h1><p className="mt-1 text-xs text-bc-muted">Best of five · First to three wins · #{match.roomSlug}</p></div><Link href="/live" className="bc-focus-ring inline-flex items-center gap-1.5 rounded px-2 py-2 text-xs font-semibold"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Back to live</Link></header>
    <div className="mt-5 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:gap-6">
      {match.players.map((player, index) => <div className={`min-w-0 ${index === 1 ? "col-start-3" : "col-start-1"}`} key={player.userId} style={{ gridRow: 1 }}><p className={`truncate text-sm font-black ${index === 0 ? "text-bc-electric" : "text-bc-pink"}`}>{player.displayName}</p><div className="mt-2 flex items-center gap-2"><span className="text-3xl font-black">{state.scores[index]}</span><span className="text-xs text-bc-muted">/ {rpsRules.winsRequired}</span></div></div>)}
      <div className="col-start-2 row-start-1 text-center"><p className="text-[10px] font-bold uppercase text-bc-muted">Round {state.round}</p><p className="mt-1 text-lg font-black text-bc-acid">VS</p></div>
    </div>
    <section className={`bc-rps-arena mt-4 ${effective.animationsEnabled && counting ? "bc-rps-counting" : ""} ${effective.animationsEnabled && revealed ? "bc-rps-revealed" : ""}`} aria-label="Match arena" data-phase={state.phase} style={{ "--bc-rps-countdown-duration": `${rpsRules.countdownMs}ms` } as CSSProperties}>
      <div className="bc-rps-countdown flex h-12 items-center justify-center gap-2 pt-3" aria-hidden="true">{counting ? <><span className="text-sm font-black uppercase text-bc-acid">{countdownLeft ? cue : "Shoot!"}</span><span className="grid h-8 w-8 place-items-center rounded-full border border-bc-electric/40 text-lg font-black text-bc-electric">{countdownLeft || "!"}</span></> : <span className="text-xs font-bold uppercase text-bc-muted">{revealed ? "Reveal" : "Choose your hand"}</span>}</div>
      <div className="relative z-10 grid grid-cols-2 gap-8 px-4 pt-2 sm:gap-16 sm:px-12">{[0, 1].map((index) => {
        const own = index === myIndex;
        const choice = counting ? "rock" : revealed?.choices[index] ?? (own ? state.ownChoice : null);
        return <div key={index} className="min-w-0 text-center"><div className={`bc-rps-hand mx-auto aspect-square w-full max-w-44 ${index === 1 ? "bc-rps-hand-right" : ""}`}><Image alt={counting ? "Closed fist counting down" : choiceLabel(choice)} src={`/games/rps/${choice ?? "hidden"}.svg?v=hands-1`} width={240} height={240} className="h-full w-full" /></div><p className="mb-4 text-xs font-semibold text-bc-muted">{own ? "You" : match.players[index].displayName}{choosing ? (own ? locked : state.opponentLocked) ? " · Locked in" : " · Choosing" : ""}</p></div>;
      })}</div>
    </section>
    <div role="status" aria-live="polite" className="min-h-16 py-4 text-center">
      {match.status === "pending" ? <p className="font-semibold">Waiting for the invitation to be accepted</p> : match.status === "finished" ? <><h2 className="flex items-center justify-center gap-2 text-2xl font-black text-bc-acid"><Trophy className="h-6 w-6" aria-hidden="true" />{result}</h2><p className="mt-1 text-xs text-bc-muted">{state.reason}</p></> : active ? <><p className="font-bold">{counting ? countdownLeft ? `${cue}... ${countdownLeft}` : "Revealing choices..." : revealed ? revealed.message : locked ? "Locked in. Waiting for your opponent..." : submittingChoice ? "Locking in your choice..." : "Pick your move"}</p><p className="mt-1 inline-flex items-center gap-1.5 text-xs text-bc-muted"><Clock3 className="h-3.5 w-3.5" aria-hidden="true" />{choosing ? `${countdown(state.roundEndsAt, now)}s this round · ` : ""}{countdown(state.matchEndsAt, now)}s match</p></> : <p className="font-semibold">Invitation {match.status}</p>}
    </div>
    {active ? <div className="grid grid-cols-3 gap-2 sm:gap-4">{rpsChoices.map((choice) => <button type="button" key={choice} aria-pressed={selectedChoice === choice} disabled={!choosing || locked || pending} onClick={() => void action("choose", choice)} className={`bc-rps-choice bc-focus-ring flex min-w-0 flex-col items-center rounded-md border px-2 py-2 disabled:opacity-50 ${selectedChoice === choice ? "border-bc-electric bg-bc-electric/10" : "border-bc-line bg-bc-panel"}`}><Image alt="" src={`/games/rps/${choice}.svg?v=hands-1`} width={96} height={96} className="h-16 w-16 sm:h-20 sm:w-20" /><span className="text-sm font-bold">{choiceLabel(choice)}</span></button>)}</div> : null}
    {error ? <div role="alert" className="mt-3 flex items-center justify-between gap-3 rounded border border-bc-pink/40 p-3 text-sm text-bc-pink"><p>{error}</p><button aria-label="Reconnect match" title="Reconnect match" onClick={() => void refresh()} type="button"><RefreshCw className="h-4 w-4" /></button></div> : null}
    {match.status === "pending" ? <div className="mt-4 flex justify-center gap-2"><Button disabled={pending} onClick={() => void action(match.currentUserRole === "target" ? "accept" : "cancel")} type="button">{match.currentUserRole === "target" ? "Accept game" : "Cancel invitation"}</Button>{match.currentUserRole === "target" ? <Button variant="ghost" disabled={pending} onClick={() => void action("decline")} type="button">Decline</Button> : null}</div> : null}
    {active ? <div className="mt-4 border-t border-bc-line pt-3">{confirmLeave ? <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-bc-muted">Leaving awards the match to your opponent.</p><Button variant="ghost" disabled={pending} onClick={() => setConfirmLeave(false)} size="sm" type="button">Stay</Button><Button variant="pink" disabled={pending} onClick={() => void action("forfeit")} size="sm" type="button">Forfeit match</Button></div> : <button className="bc-focus-ring flex items-center gap-1.5 text-xs text-bc-muted" onClick={() => setConfirmLeave(true)} type="button"><Flag className="h-3.5 w-3.5" />Forfeit</button>}</div> : null}
    {state.rounds.length ? <section className="mt-5 border-t border-bc-line pt-4"><h2 className="text-xs font-bold uppercase text-bc-muted">Round results</h2><ol className="mt-2 space-y-2">{state.rounds.map((round) => <li key={round.number} className="flex flex-wrap items-center justify-between gap-2 text-xs"><span className="text-bc-muted">Round {round.number}</span><span>{choiceLabel(round.choices[myIndex])} / {choiceLabel(round.choices[opponent])}</span><span className={round.winner === myIndex ? "text-bc-acid" : "text-bc-muted"}>{round.winner === null ? "Draw" : round.winner === myIndex ? "Won" : "Lost"}</span></li>)}</ol></section> : null}
    {match.status === "finished" ? <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-bc-line pt-4"><p className="text-xs text-bc-muted">{stay ? "Match saved." : "Returning to live in a few seconds."}</p><Button size="sm" variant="ghost" onClick={() => setStay(true)} type="button"><Check className="h-3.5 w-3.5" />Keep results open</Button></div> : null}
  </main>;
}
