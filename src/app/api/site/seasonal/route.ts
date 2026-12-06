import { NextResponse } from "next/server";
import { getSeasonalSettings } from "@/lib/admin/seasonal-effects-service";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(await getSeasonalSettings(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[seasonal] Settings unavailable", error);
    return NextResponse.json({ error: "Seasonal settings unavailable." }, { status: 503 });
  }
}
