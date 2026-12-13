import Image from "next/image";
import { PublicShell } from "@/components/layout/public-shell";
import { ChallengePlayerButton } from "@/components/games/challenge-player-button";
import { ButtonLink } from "@/components/ui/button";
import { getCurrentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import type { RpsState } from "@/lib/games/rps-core";

export const dynamic = "force-dynamic";
export default async function RpsPage() {
  const user = await getCurrentUser();
  const recent = user ? await prisma.rpsMatch.findMany({ where: { status: "finished", OR: [{ challengerId: user.id }, { targetId: user.id }] }, orderBy: { endedAt: "desc" }, take: 8 }) : [];
  return <PublicShell><main className="mx-auto max-w-5xl px-4 py-8"><h1 className="text-3xl font-black">Rock, Paper, Scissors</h1><div className="mt-5 grid gap-6 md:grid-cols-2"><Image src="/games/rps/versus.svg" alt="Rock, paper and scissors in the Bouncecore arena" width={640} height={320} className="w-full rounded-md" /><div className="self-center"><p className="text-lg font-bold">Best of five. First to three wins.</p><p className="mt-3 text-sm leading-6 text-bc-muted">Rock beats scissors. Scissors beat paper. Paper beats rock. Choose a hand within 30 seconds to lock it in immediately. Both choices are revealed together after the countdown; draws replay. Matches last up to five minutes.</p><p className="mt-3 text-sm text-bc-acid">Free to play. No stars are charged.</p><div className="mt-5">{user ? <ChallengePlayerButton gameId="rock-paper-scissors" /> : <ButtonLink href="/auth/login" size="sm">Sign in to challenge a player</ButtonLink>}</div></div></div>{recent.length ? <section className="mt-8 border-t border-bc-line pt-5"><h2 className="font-black">Your recent matches</h2><div className="mt-3 divide-y divide-bc-line">{recent.map((match) => { const state = match.state as unknown as RpsState; const player = match.challengerId === user?.id ? 0 : 1; return <article className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm" key={match.id}><span>{match.challengerDisplayName} vs {match.targetDisplayName}</span><span className={state.winner === player ? "font-bold text-bc-acid" : "text-bc-muted"}>{state.scores.join(" - ")} · {state.winner === null ? "Draw" : state.winner === player ? "Won" : "Lost"}</span></article>; })}</div></section> : null}</main></PublicShell>;
}
