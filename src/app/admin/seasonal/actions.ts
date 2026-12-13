"use server";

import { revalidatePath } from "next/cache";
import { requireSignedInUser } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/rbac";
import { updateSeasonalSettings } from "@/lib/admin/seasonal-effects-service";
import type { SeasonalSettings } from "@/lib/admin/seasonal-effects-core";

export type SeasonalActionState = { status: "idle" | "success" | "error"; message?: string; settings?: SeasonalSettings };

export async function saveSeasonalSettings(_previous: SeasonalActionState, form: FormData): Promise<SeasonalActionState> {
  const actor = await requireSignedInUser();
  if (!hasPermission(actor, "site.manage")) return { status: "error", message: "You do not have permission to manage seasonal decorations." };
  try {
    const raw = form.get("settings");
    if (typeof raw !== "string" || raw.length > 10_000) throw new Error("Invalid seasonal settings.");
    const settings = await updateSeasonalSettings(JSON.parse(raw), actor.id);
    revalidatePath("/", "layout");
    return { status: "success", message: "Seasonal settings saved. Open pages update within about a minute.", settings };
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Seasonal settings could not be saved." };
  }
}
