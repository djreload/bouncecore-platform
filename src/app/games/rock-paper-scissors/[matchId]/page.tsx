import { notFound } from "next/navigation";
import { PublicShell } from "@/components/layout/public-shell";
import { requireSignedInUser } from "@/lib/auth/guards";
import { updateRpsMatch } from "@/lib/games/rps-service";
import { RpsGame } from "./rps-game";

export const dynamic = "force-dynamic";
export default async function RpsMatchPage({ params }: { params: Promise<{ matchId: string }> }) {
  const user = await requireSignedInUser();
  const match = await updateRpsMatch((await params).matchId, user.id, "read").catch(() => null);
  if (!match) notFound();
  return <PublicShell><RpsGame initialMatch={match} /></PublicShell>;
}
