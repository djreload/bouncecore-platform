"use client";

import { Gamepad2 } from "lucide-react";
import { challengePickerEvent, type ChallengeGameId } from "@/lib/games/challenge-core";
import { cn } from "@/lib/utils";

export function ChallengePlayerButton({ roomId, targetUserId, gameId, className, disabled = false, iconOnly = false }: { roomId?: string | null; targetUserId?: string; gameId?: ChallengeGameId; className?: string; disabled?: boolean; iconOnly?: boolean }) {
  return <button aria-label="Challenge player" title="Challenge player" className={cn("bc-focus-ring inline-flex min-h-8 items-center justify-center gap-1.5 rounded-md border border-bc-line bg-bc-ink px-2 text-xs font-semibold text-white disabled:opacity-40", className)} disabled={disabled} onClick={() => window.dispatchEvent(new CustomEvent(challengePickerEvent, { detail: { roomId, targetUserId, gameId } }))} type="button"><Gamepad2 className="h-3.5 w-3.5 shrink-0 text-bc-electric" aria-hidden="true" />{iconOnly ? null : "Challenge player"}</button>;
}
