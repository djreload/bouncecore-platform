import type { PublicChatPresenceUserRow } from "@/app/chat/state";
import type { SheepThrowSettings, SheepThrowSprite } from "@/lib/chat/sheep-throw-settings";

export const sheepThrowSentEvent = "bouncecore:sheep-throws-sent";

export type SheepThrowComposerData = {
  balance: number;
  freeThrowAvailable: boolean;
  remainingCooldownSeconds: number;
  settings: Pick<SheepThrowSettings, "enabled" | "costStars" | "cooldownSeconds">;
  sprites: SheepThrowSprite[];
  users: PublicChatPresenceUserRow[];
};

export type SheepThrowGroupReceipt = {
  balance: number;
  costStars: number;
  cooldownSeconds: number;
  latestThrowAt: string;
  recipientCount: number;
};
