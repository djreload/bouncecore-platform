import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { appOrigin } from "@/lib/http/app-url";
import { updateRpsMatch } from "@/lib/games/rps-service";
import { consumeRateLimit } from "@/lib/security/request-rate-limit";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ matchId: string }> };
const json = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
export async function GET(_request: Request, context: Context) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Sign in to play." }, 401);
  try { return json({ match: await updateRpsMatch((await context.params).matchId, user.id, "read") }); }
  catch { return json({ error: "This private match is not available." }, 404); }
}
export async function POST(request: Request, context: Context) {
  if ((request.headers.get("origin") && request.headers.get("origin") !== appOrigin(request)) || request.headers.get("sec-fetch-site") === "cross-site") return json({ error: "Play from this site." }, 403);
  const user = await getCurrentUser();
  if (!user) return json({ error: "Sign in to play." }, 401);
  const rate = await consumeRateLimit({ scope: "rps-moves", identifier: user.id, limit: 60, windowSeconds: 60 });
  if (!rate.allowed) return json({ error: "Please wait before trying again." }, 429);
  try {
    const payload = await request.json();
    if (payload?.action !== "choose" && payload?.action !== "forfeit") throw new Error("Choose a valid action.");
    if (payload.action === "choose" && !Number.isInteger(payload.round)) throw new Error("Choose for the current round.");
    return json({ match: await updateRpsMatch((await context.params).matchId, user.id, payload.action, payload.choice, payload.round) });
  } catch (error) { return json({ error: error instanceof Error ? error.message : "Move failed." }, 400); }
}
