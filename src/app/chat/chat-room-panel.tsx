"use client";
import { sheepThrowSentEvent, type SheepThrowGroupReceipt } from "@/lib/chat/sheep-throw-compose";

import Image from "next/image";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
  type UIEvent
} from "react";
import {
  AtSign,
  Ban,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileArchive,
  Flag,
  ImageIcon,
  LoaderCircle,
  Lock,
  LogIn,
  MessageSquare,
  Paperclip,
  Pencil,
  Plus,
  Reply,
  Search,
  Send,
  ShieldAlert,
  Smile,
  Sparkles,
  Star,
  Swords,
  Target,
  Timer,
  Trash2,
  UsersRound,
  X
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { MobileThrowPicker } from "@/components/chat/mobile-throw-picker";
import { usePerformancePreferences } from "@/components/performance/use-performance-preferences";
import { SeasonalChatBackground } from "@/components/seasonal/seasonal-site-effects";
import { ChatEffectSelector } from "@/app/chat/chat-effect-selector";
import { ChatEffectText } from "@/app/chat/chat-effect-text";
import { roleBadgeTone, roleDisplayName, visibleRoleBadges, type RoleDisplayNameMap } from "@/lib/auth/role-display";
import { hasPermission, hasRole } from "@/lib/auth/rbac";
import { chatReactionOptions } from "@/lib/chat/reactions";
import { countNewChatMessageIds, shouldFollowLatestChatMessage } from "@/lib/chat/chat-scroll-core";
import { canEditChatMessage } from "@/lib/chat/chat-message-edit-core";
import { getActiveMentionQuery, mentionTokenFromDisplayName, replaceActiveMention } from "@/lib/chat/mentions";
import {
  defaultSheepThrowSettings,
  formatSheepThrowCooldownLabel,
  getAvailableSheepThrowSprites,
  type SheepThrowSprite,
  type SheepThrowSettings
} from "@/lib/chat/sheep-throw-settings";
import { cn } from "@/lib/utils";
import {
  defaultRaveWarSettings,
  formatRaveWarCooldownLabel,
  type RaveWarSettings
} from "@/lib/rave-wars/rave-war-settings";
import {
  initialPublicChatActionState,
  type PublicChatActionState,
  type PublicChatAssetRow,
  type PublicChatMessageRow,
  type PublicChatPresenceUserRow,
  type PublicChatRoomRow,
  type PublicChatUser
} from "@/app/chat/state";
import { reconnectDelayMs } from "@/lib/realtime/reconnect";
import { liveStarSendAmounts } from "@/lib/stars/star-send-core";

type ChatRoomPanelProps = {
  assets: PublicChatAssetRow[];
  rooms: PublicChatRoomRow[];
  selectedRoom: PublicChatRoomRow | null;
  messages: PublicChatMessageRow[];
  presenceUsers?: PublicChatPresenceUserRow[];
  currentUser: PublicChatUser | null;
  currentStarBalance?: number;
  raveWarEffectiveCostStars?: number;
  raveWarRemainingCooldownSeconds?: number;
  raveWarSettings?: RaveWarSettings;
  sheepFreeThrowAvailable?: boolean;
  sheepRemainingCooldownSeconds?: number;
  sheepSettings?: SheepThrowSettings;
  roleDisplayLabels: RoleDisplayNameMap;
  className?: string;
  compact?: boolean;
  hideHeader?: boolean;
  mobileLiveMode?: boolean;
  messagesClassName?: string;
  showPresenceRail?: boolean;
  showRoomLinks?: boolean;
};

type GifResult = {
  id: string;
  provider: "giphy" | "klipy";
  title: string;
  gifUrl: string;
  previewUrl: string;
  width?: number | null;
  height?: number | null;
  sourceUrl?: string;
  rating?: string;
};

type SyncedMessages = {
  roomId: string;
  messages: PublicChatMessageRow[];
};

type ChatStreamPayload = {
  messages?: PublicChatMessageRow[];
};

type ChatPresenceStreamPayload = {
  presenceUsers?: PublicChatPresenceUserRow[];
};

type ChatRoomStreamPayload = {
  room?: PublicChatRoomRow | null;
};

type ChatReplyTarget = {
  id: string;
  body: string;
  kind: string;
  mediaAlt: string | null;
  deletedAt: string | null;
  authorDisplayName: string;
  starAmount?: number | null;
  starNote?: string | null;
};

type MentionSuggestion = {
  displayName: string;
  token: string;
  userId: string | null;
};

type SyncedPresence = {
  roomId: string;
  users: PublicChatPresenceUserRow[];
};

type ChatFormAction = (formData: FormData) => void | Promise<void>;

const reportReasonOptions = ["spam", "harassment", "hate", "explicit", "copyright", "other"] as const;
const inlineBanDurationOptions = [
  { label: "1 hour", value: "1h" },
  { label: "24 hours", value: "24h" },
  { label: "7 days", value: "7d" },
  { label: "Permanent", value: "permanent" }
] as const;
const messageActionButtonClass =
  "bc-focus-ring inline-flex min-h-7 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-bc-line bg-bc-ink px-2 text-xs font-black text-white transition hover:border-bc-electric/60 disabled:pointer-events-none disabled:opacity-50";

function formatTime(value: string) {
  return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" }).format(
    new Date(value)
  );
}

function roomTone(type: string) {
  if (type === "live") {
    return "acid" as const;
  }

  if (type === "vip") {
    return "pink" as const;
  }

  return "cyan" as const;
}

function imageSize(width: number | null | undefined, height: number | null | undefined) {
  return {
    width: width ?? 360,
    height: height ?? 260
  };
}

function slowModeLabel(seconds: number) {
  if (seconds >= 60) {
    const minutes = Math.round(seconds / 60);

    return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  }

  return `${seconds} second${seconds === 1 ? "" : "s"}`;
}

function authorInitial(value: string) {
  return value.trim().charAt(0).toUpperCase() || "?";
}

function chatMessagePreviewText(message: ChatReplyTarget) {
  if (message.deletedAt) {
    return "Message removed by moderation.";
  }

  if (message.kind === "gif") {
    return message.mediaAlt ? `GIF: ${message.mediaAlt}` : "GIF";
  }

  if (message.kind === "sticker" || message.kind === "emoji") {
    return message.mediaAlt ?? message.body;
  }

  if (message.kind === "stars") {
    return `${(message.starAmount ?? 0).toLocaleString("en-GB")} stars${message.starNote ? `: ${message.starNote}` : ""}`;
  }

  return message.body.replace(/\s+/g, " ").trim();
}

function presenceStatusTone(status: PublicChatPresenceUserRow["status"]) {
  return status === "online" ? "bg-bc-acid shadow-[0_0_10px_rgba(163,255,18,0.72)]" : "bg-bc-amber shadow-[0_0_10px_rgba(255,176,32,0.55)]";
}

function presenceStatusLabel(status: PublicChatPresenceUserRow["status"]) {
  return status === "online" ? "Online" : "Away";
}

function formatPresenceLastActive(value: string) {
  return formatTime(value);
}

function ChatPresenceRail({
  availableThrowSprites,
  currentUserCanThrowSheep,
  currentUserCanStartRaveWars,
  currentUserId,
  defaultThrowSprite,
  formAction,
  open,
  pending,
  raveWarDisabledReason,
  raveWarStatusLabel,
  roleDisplayLabels,
  roomId,
  roomLockedForUser,
  sheepThrowDisabledReason,
  sheepThrowStatusLabel,
  users,
  onToggle
}: {
  availableThrowSprites: SheepThrowSprite[];
  currentUserCanThrowSheep: boolean;
  currentUserCanStartRaveWars: boolean;
  currentUserId: string | null;
  defaultThrowSprite: SheepThrowSprite | undefined;
  formAction: ChatFormAction;
  open: boolean;
  pending: boolean;
  raveWarDisabledReason: string | null;
  raveWarStatusLabel: string;
  roleDisplayLabels: RoleDisplayNameMap;
  roomId: string | null;
  roomLockedForUser: boolean;
  sheepThrowDisabledReason: string | null;
  sheepThrowStatusLabel: string;
  users: PublicChatPresenceUserRow[];
  onToggle: () => void;
}) {
  const onlineCount = users.filter((user) => user.status === "online").length;

  return (
    <>
      <button
        aria-expanded={open}
        aria-label={open ? "Hide online users" : "Show online users"}
        className="bc-focus-ring absolute -left-9 top-3 z-30 hidden h-8 w-8 place-items-center rounded-l-md border border-r-0 border-bc-line bg-bc-panel text-white shadow-lg shadow-black/25 transition hover:border-bc-electric/60 hover:text-bc-electric lg:grid"
        onClick={onToggle}
        title={open ? "Hide online users" : "Show online users"}
        type="button"
      >
        {open ? <ChevronRight className="h-4 w-4" aria-hidden="true" /> : <ChevronLeft className="h-4 w-4" aria-hidden="true" />}
      </button>
      <aside
        aria-label="Online chat users"
        className={cn(
          "absolute right-full top-0 z-20 hidden h-full w-56 min-w-56 flex-col overflow-hidden rounded-l-md border border-r-0 border-bc-line bg-bc-panel shadow-2xl shadow-black/35 transition duration-300 ease-out lg:flex",
          open ? "translate-x-0 opacity-100" : "pointer-events-none translate-x-full opacity-0"
        )}
      >
        <div className="shrink-0 border-b border-bc-line p-3">
          <div className="flex min-w-0 items-center gap-2">
            <UsersRound className="h-4 w-4 shrink-0 text-bc-electric" aria-hidden="true" />
            <h3 className="truncate text-sm font-black">Online users</h3>
          </div>
          <p className="mt-2 text-xs text-bc-muted">
            {onlineCount} online / {Math.max(0, users.length - onlineCount)} away
          </p>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {users.length ? (
            <div className="grid gap-2">
              {users.map((user) => {
                const canShowMessageAction = Boolean(currentUserId && user.id !== currentUserId);
                const canShowThrowAction = Boolean(currentUserCanThrowSheep && currentUserId && roomId && user.id !== currentUserId);
                const canShowRaveWarAction = Boolean(currentUserCanStartRaveWars && currentUserId && roomId && user.id !== currentUserId);
                const throwDisabled =
                  pending ||
                  roomLockedForUser ||
                  user.status !== "online" ||
                  Boolean(sheepThrowDisabledReason);
                const raveWarDisabled = pending || roomLockedForUser || user.status !== "online" || Boolean(raveWarDisabledReason);

                return (
                  <article className="rounded-md border border-bc-line bg-bc-ink p-2" key={user.id}>
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="relative grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-md border border-bc-line bg-bc-panel text-xs font-black text-bc-electric">
                        {user.avatarUrl ? (
                          <Image alt="" className="h-full w-full object-cover" height={32} src={user.avatarUrl} unoptimized width={32} />
                        ) : (
                          authorInitial(user.displayName)
                        )}
                        <span
                          aria-label={presenceStatusLabel(user.status)}
                          className={cn("absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-bc-ink", presenceStatusTone(user.status))}
                          title={presenceStatusLabel(user.status)}
                        />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-black">{user.displayName}</p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-semibold">
                          <span className="text-bc-muted">
                            {presenceStatusLabel(user.status)} / {formatPresenceLastActive(user.lastActiveAt)}
                          </span>
                          <span className="inline-flex items-center gap-1 font-black text-red-400" title="Throw hits this livestream">
                            <Target className="h-3 w-3" aria-hidden="true" />
                            {user.throwHitCount.toLocaleString("en-GB")}
                          </span>
                        </div>
                      </div>
                    </div>
                    {visibleRoleBadges(user.roles).length ? (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {visibleRoleBadges(user.roles).slice(0, 2).map((role) => (
                          <Badge className="py-0 text-[10px]" key={role} tone={roleBadgeTone(role)}>
                            {roleDisplayName(role, roleDisplayLabels)}
                          </Badge>
                        ))}
                      </div>
                    ) : null}
                    {canShowMessageAction ? (
                      <ButtonLink
                        className="mt-2 w-full min-h-7 px-2 text-[11px]"
                        href={`/account/messages?user=${encodeURIComponent(user.id)}`}
                        size="sm"
                        variant="ghost"
                      >
                        <MessageSquare className="h-3.5 w-3.5 text-bc-electric" aria-hidden="true" />
                        Message
                      </ButtonLink>
                    ) : null}
                    {canShowRaveWarAction ? (
                      <form action={formAction} className="mt-2">
                        <input name="intent" type="hidden" value="rave-war" />
                        <input name="roomId" type="hidden" value={roomId ?? ""} />
                        <input name="targetUserId" type="hidden" value={user.id} />
                        <Button
                          className="w-full min-h-7 px-2 text-[11px]"
                          disabled={raveWarDisabled}
                          size="sm"
                          title={
                            user.status !== "online"
                              ? "User must be online and active."
                              : raveWarDisabledReason ?? `Start a private Rave War for ${raveWarStatusLabel}`
                          }
                          type="submit"
                          variant="ghost"
                        >
                          <Swords className="h-3.5 w-3.5 text-bc-electric" aria-hidden="true" />
                          Rave War
                        </Button>
                      </form>
                    ) : null}
                    {canShowThrowAction ? (
                      <form
                        action={formAction}
                        className={cn("mt-2 grid gap-1", availableThrowSprites.length > 1 && "grid-cols-[minmax(0,1fr)_auto]")}
                      >
                        <input name="intent" type="hidden" value="sheep" />
                        <input name="roomId" type="hidden" value={roomId ?? ""} />
                        <input name="targetUserId" type="hidden" value={user.id} />
                        {availableThrowSprites.length > 1 ? (
                          <select
                            aria-label="Throw type"
                            className="min-h-7 min-w-0 rounded-md border border-bc-line bg-bc-panel px-2 text-[11px] font-black text-white"
                            defaultValue={defaultThrowSprite?.id}
                            disabled={throwDisabled}
                            name="throwSpriteId"
                            title="Choose what to throw"
                          >
                            {availableThrowSprites.map((sprite) => (
                              <option key={sprite.id} value={sprite.id}>
                                {sprite.label}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input name="throwSpriteId" type="hidden" value={defaultThrowSprite?.id ?? "sheep"} />
                        )}
                        <Button
                          className="min-h-7 px-2 text-[11px]"
                          disabled={throwDisabled}
                          size="sm"
                          title={
                            user.status !== "online"
                              ? "User must be online and active."
                              : sheepThrowDisabledReason ?? `Throw for ${sheepThrowStatusLabel}`
                          }
                          type="submit"
                          variant="ghost"
                        >
                          <Target className="h-3.5 w-3.5 text-red-400" aria-hidden="true" />
                          Throw
                        </Button>
                      </form>
                    ) : null}
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="grid h-full min-h-40 place-items-center rounded-md border border-dashed border-bc-line bg-bc-ink p-4 text-center">
              <div>
                <UsersRound className="mx-auto h-6 w-6 text-bc-muted" aria-hidden="true" />
                <p className="mt-3 text-xs text-bc-muted">No recent chat activity yet.</p>
              </div>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}

export function ChatRoomPanel({
  assets,
  rooms,
  selectedRoom,
  messages,
  presenceUsers = [],
  currentUser,
  currentStarBalance = 0,
  raveWarEffectiveCostStars,
  raveWarRemainingCooldownSeconds = 0,
  raveWarSettings = defaultRaveWarSettings,
  sheepFreeThrowAvailable = false,
  sheepRemainingCooldownSeconds = 0,
  sheepSettings = defaultSheepThrowSettings,
  roleDisplayLabels,
  className,
  compact = false,
  hideHeader = false,
  mobileLiveMode = false,
  messagesClassName,
  showPresenceRail = false,
  showRoomLinks = true
}: ChatRoomPanelProps) {
  const { effective: performancePreferences } = usePerformancePreferences();
  const [state, setState] = useState<PublicChatActionState>(initialPublicChatActionState);
  const [dismissedSuccessRevision, setDismissedSuccessRevision] = useState<number | null>(null);
  const [pending, setPending] = useState(false);
  const [gifPanelOpen, setGifPanelOpen] = useState(false);
  const [assetPanelOpen, setAssetPanelOpen] = useState(false);
  const [attachmentUploading, setAttachmentUploading] = useState(false);
  const [starsPanelOpen, setStarsPanelOpen] = useState(false);
  const [composerToolsOpen, setComposerToolsOpen] = useState(false);
  const [throwPickerOpen, setThrowPickerOpen] = useState(false);
  const closeThrowPicker = useCallback(() => setThrowPickerOpen(false), []);
  const [presenceRailOpen, setPresenceRailOpen] = useState(true);
  const [gifQuery, setGifQuery] = useState("rave");
  const [gifResults, setGifResults] = useState<GifResult[]>([]);
  const [gifError, setGifError] = useState<string | null>(null);
  const [gifLoading, setGifLoading] = useState(false);
  const [gifLoadedQuery, setGifLoadedQuery] = useState("rave");
  const [gifNextOffset, setGifNextOffset] = useState<number | null>(null);
  const [composerBody, setComposerBody] = useState("");
  const [selectedEffectId, setSelectedEffectId] = useState("");
  const [replyTarget, setReplyTarget] = useState<ChatReplyTarget | null>(null);
  const [editingMessage, setEditingMessage] = useState<PublicChatMessageRow | null>(null);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [openMessageActionsId, setOpenMessageActionsId] = useState<string | null>(null);
  const [openModerationMessageId, setOpenModerationMessageId] = useState<string | null>(null);
  const [unseenMessageCount, setUnseenMessageCount] = useState(0);
  const [syncedMessages, setSyncedMessages] = useState<SyncedMessages | null>(null);
  const [syncedPresence, setSyncedPresence] = useState<SyncedPresence | null>(null);
  const [syncedRoom, setSyncedRoom] = useState<PublicChatRoomRow | null>(null);
  const [localStarBalance, setLocalStarBalance] = useState(currentStarBalance);
  const [localSheepFreeThrowAvailable, setLocalSheepFreeThrowAvailable] = useState(sheepFreeThrowAvailable);
  const [sheepCooldownRemaining, setSheepCooldownRemaining] = useState(sheepRemainingCooldownSeconds);
  useEffect(() => {
    function handleThrowsSent(event: Event) {
      const receipt = (event as CustomEvent<SheepThrowGroupReceipt>).detail;
      if (!receipt || !Number.isFinite(receipt.balance) || !Number.isFinite(receipt.cooldownSeconds)) return;
      setLocalStarBalance(receipt.balance);
      setLocalSheepFreeThrowAvailable(false);
      setSheepCooldownRemaining(receipt.cooldownSeconds);
    }
    window.addEventListener(sheepThrowSentEvent, handleThrowsSent);
    return () => window.removeEventListener(sheepThrowSentEvent, handleThrowsSent);
  }, []);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const attachmentInputRef = useRef<HTMLInputElement>(null);
  const messagesViewportRef = useRef<HTMLDivElement>(null);
  const seasonalComposerRef = useRef<HTMLDivElement>(null);
  const followLatestMessagesRef = useRef(true);
  const knownMessageIdsRef = useRef<Set<string>>(new Set());
  const knownMessagesRoomIdRef = useRef<string | undefined>(undefined);
  const gifResultsViewportRef = useRef<HTMLDivElement>(null);
  const gifLoadingRef = useRef(false);
  const chatActionPendingRef = useRef(false);
  const selectedRoomId = selectedRoom?.id;
  const showActionFeedback = Boolean(
    state.message && (state.status !== "success" || state.revision !== dismissedSuccessRevision)
  );

  const formAction = useCallback<ChatFormAction>(async (formData) => {
    if (chatActionPendingRef.current) {
      return;
    }

    const roomId = formData.get("roomId");
    const intent = formData.get("intent");

    if (typeof roomId !== "string" || !roomId) {
      setState({
        intent: typeof intent === "string" ? intent : undefined,
        message: "Choose a chat room before sending a message.",
        status: "error"
      });
      return;
    }

    chatActionPendingRef.current = true;
    setPending(true);

    try {
      const response = await fetch(`/api/chat/rooms/${encodeURIComponent(roomId)}/messages`, {
        body: formData,
        cache: "no-store",
        credentials: "same-origin",
        method: "POST"
      });
      const payload = (await response.json()) as PublicChatActionState;

      if (!payload || (payload.status !== "success" && payload.status !== "error")) {
        throw new Error("Chat returned an invalid response.");
      }

      setState(payload);
    } catch {
      setState({
        intent: typeof intent === "string" ? intent : undefined,
        message: "Connection dropped. Your text is still here; reconnect and send again.",
        status: "error"
      });
    } finally {
      chatActionPendingRef.current = false;
      setPending(false);
    }
  }, []);
  const visibleRoom = syncedRoom && syncedRoom.id === selectedRoomId ? syncedRoom : selectedRoom;
  const visibleMessages = syncedMessages && syncedMessages.roomId === selectedRoomId ? syncedMessages.messages : messages;
  const visiblePresence = syncedPresence && syncedPresence.roomId === selectedRoomId ? syncedPresence.users : presenceUsers;
  const onlinePresenceUserIds = useMemo(
    () => new Set(visiblePresence.filter((user) => user.status === "online").map((user) => user.id)),
    [visiblePresence]
  );
  const currentUserCanModerate = hasPermission(currentUser, "moderation.use");
  const currentUserCanClearChat = Boolean(currentUser && (hasRole(currentUser, "admin") || hasRole(currentUser, "owner")));
  const currentUserCanThrowSheep = Boolean(currentUser && hasRole(currentUser, "supporter"));
  const currentUserCanStartRaveWars = Boolean(currentUser && raveWarSettings.enabled);
  const availableThrowSprites = useMemo(() => getAvailableSheepThrowSprites(sheepSettings), [sheepSettings]);
  const defaultThrowSprite = availableThrowSprites[0];
  const effectiveRaveWarCostStars = raveWarEffectiveCostStars ?? raveWarSettings.costStars;
  const raveWarDisabledReason = !raveWarSettings.enabled
    ? "Rave Wars are disabled."
    : raveWarRemainingCooldownSeconds > 0
      ? `Rave War cooldown: ${formatRaveWarCooldownLabel(raveWarRemainingCooldownSeconds)}.`
      : effectiveRaveWarCostStars > currentStarBalance
        ? `You need ${effectiveRaveWarCostStars.toLocaleString("en-GB")} stars to start a Rave War.`
        : null;
  const raveWarStatusLabel = effectiveRaveWarCostStars > 0 ? `${effectiveRaveWarCostStars.toLocaleString("en-GB")} stars` : "free";
  const effectiveSheepCostStars = localSheepFreeThrowAvailable ? 0 : sheepSettings.costStars;
  const currentUserCanAffordSheep = localStarBalance >= effectiveSheepCostStars;
  const sheepThrowCostLabel = localSheepFreeThrowAvailable
    ? "Free live throw"
    : effectiveSheepCostStars > 0
      ? `${effectiveSheepCostStars.toLocaleString("en-GB")} stars`
      : "Free";
  const sheepCooldownActive = sheepCooldownRemaining > 0;
  const sheepCooldownLabel = formatSheepThrowCooldownLabel(sheepCooldownRemaining);
  const sheepThrowStatusLabel = !sheepSettings.enabled
    ? "Off"
    : sheepCooldownActive
      ? `Wait ${sheepCooldownLabel}`
      : !currentUserCanAffordSheep
        ? `Need ${sheepThrowCostLabel}`
        : sheepThrowCostLabel;
  const sheepThrowDisabledReason = !sheepSettings.enabled
    ? "Sheep throws are disabled."
    : sheepCooldownActive
      ? `Sheep throw cooldown has ${sheepCooldownLabel} remaining.`
      : !currentUserCanAffordSheep
        ? `You need ${sheepThrowCostLabel} to throw sheep.`
        : null;
  const roomLockedForUser = Boolean(visibleRoom?.lockedAt && !currentUserCanModerate);
  const stickerAssets = assets.filter((asset) => asset.kind === "sticker");
  const emojiAssets = assets.filter((asset) => asset.kind === "emoji");
  const liveStarsEnabled = Boolean(selectedRoom && visibleRoom?.type === "live");
  const mentionSuggestions = useMemo<MentionSuggestion[]>(() => {
    const seen = new Set<string>();
    const suggestions: MentionSuggestion[] = [];
    const addSuggestion = (displayName: string, userId: string | null) => {
      const token = mentionTokenFromDisplayName(displayName);
      const key = token.toLowerCase();

      if (!key || seen.has(key)) {
        return;
      }

      seen.add(key);
      suggestions.push({
        displayName,
        token,
        userId
      });
    };

    if (currentUser) {
      addSuggestion(currentUser.displayName, currentUser.id);
    }

    for (const user of visiblePresence) {
      addSuggestion(user.displayName, user.id);
    }

    for (const message of visibleMessages) {
      addSuggestion(message.authorDisplayName, message.authorUserId);
    }

    return suggestions.slice(0, 12);
  }, [currentUser, visibleMessages, visiblePresence]);
  const filteredMentionSuggestions = useMemo(() => {
    if (mentionQuery === null) {
      return [];
    }

    const normalizedQuery = mentionQuery.toLowerCase();

    return mentionSuggestions
      .filter((suggestion) => suggestion.token.toLowerCase().startsWith(normalizedQuery))
      .slice(0, 6);
  }, [mentionQuery, mentionSuggestions]);
  const activeReplyTarget = replyTarget && visibleMessages.some((message) => message.id === replyTarget.id) ? replyTarget : null;

  const closeComposerPanels = useCallback(() => {
    setComposerToolsOpen(false);
    setGifPanelOpen(false);
    setAssetPanelOpen(false);
    setStarsPanelOpen(false);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    window.dispatchEvent(new CustomEvent("bouncecore:chat-presence", { detail: { users: visiblePresence } }));
  }, [visiblePresence]);

  useEffect(() => {
    if (!showPresenceRail) {
      return;
    }

    document.documentElement.style.setProperty("--bc-live-presence-rail-width", presenceRailOpen ? "224px" : "0px");

    return () => {
      document.documentElement.style.removeProperty("--bc-live-presence-rail-width");
    };
  }, [presenceRailOpen, showPresenceRail]);

  const scrollToLatestMessage = useCallback((force = false) => {
    const viewport = messagesViewportRef.current;

    if (!viewport || (!force && !followLatestMessagesRef.current)) {
      return;
    }

    followLatestMessagesRef.current = true;
    setUnseenMessageCount(0);
    window.requestAnimationFrame(() => {
      viewport.scrollTop = viewport.scrollHeight;
    });
  }, []);

  const handleMessagesScroll = useCallback((event: UIEvent<HTMLDivElement>) => {
    const followsLatest = shouldFollowLatestChatMessage(event.currentTarget);
    followLatestMessagesRef.current = followsLatest;

    if (followsLatest) {
      setUnseenMessageCount(0);
    }
  }, []);

  const jumpToLatestMessages = useCallback(() => {
    scrollToLatestMessage(true);
  }, [scrollToLatestMessage]);

  const loadLatestMessages = useCallback(async (roomId: string) => {
    const response = await fetch(`/api/chat/rooms/${encodeURIComponent(roomId)}/messages`, {
      cache: "no-store"
    });
    const payload = (await response.json()) as { messages?: PublicChatMessageRow[]; presenceUsers?: PublicChatPresenceUserRow[] };

    if (response.ok && payload.messages) {
      setSyncedMessages({
        roomId,
        messages: payload.messages
      });

      if (payload.presenceUsers) {
        setSyncedPresence({
          roomId,
          users: payload.presenceUsers
        });
      }
    }
  }, []);

  useEffect(() => {
    if (!selectedRoomId) {
      return;
    }

    let active = true;
    const roomId = selectedRoomId;
    let fallbackInterval: number | null = null;
    let eventSource: EventSource | null = null;
    let reconnectAttempt = 0;
    let reconnectTimer: number | null = null;

    async function refreshMessages() {
      if (!active) {
        return;
      }

      try {
        await loadLatestMessages(roomId);
      } catch {
        // Keep showing the current messages if a polling request fails.
      }
    }

    function startPollingFallback() {
      if (fallbackInterval !== null) {
        return;
      }

      void refreshMessages();
      fallbackInterval = window.setInterval(refreshMessages, performancePreferences.realtimeUpdatesEnabled ? 5000 : 15_000);
    }

    function stopPollingFallback() {
      if (fallbackInterval !== null) {
        window.clearInterval(fallbackInterval);
        fallbackInterval = null;
      }
    }

    function clearReconnectTimer() {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    }

    function scheduleReconnect(immediate = false) {
      if (!active || !("EventSource" in window) || document.visibilityState === "hidden") {
        return;
      }

      if (immediate) {
        clearReconnectTimer();
      } else if (reconnectTimer !== null) {
        return;
      }

      const delay = immediate ? 0 : reconnectDelayMs(reconnectAttempt);
      reconnectAttempt += 1;
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        connectEventSource();
      }, delay);
    }

    function connectEventSource() {
      if (!active || eventSource || !("EventSource" in window) || document.visibilityState === "hidden") {
        return;
      }

      const source = new EventSource(`/api/chat/rooms/${encodeURIComponent(roomId)}/stream`);
      eventSource = source;

      source.onopen = () => {
        if (!active || eventSource !== source) {
          return;
        }

        reconnectAttempt = 0;
        stopPollingFallback();
      };

      source.addEventListener("messages", (event) => {
        if (!active) {
          return;
        }

        try {
          const payload = JSON.parse((event as MessageEvent<string>).data) as ChatStreamPayload;

          if (payload.messages) {
            setSyncedMessages({
              roomId,
              messages: payload.messages
            });
          }
        } catch {
          // Ignore malformed stream events and keep the current chat view.
        }
      });

      source.addEventListener("room", (event) => {
        if (!active) {
          return;
        }

        try {
          const payload = JSON.parse((event as MessageEvent<string>).data) as ChatRoomStreamPayload;

          if (payload.room?.id === roomId) {
            setSyncedRoom(payload.room);
          }
        } catch {
          // Ignore malformed room events and keep the current room state.
        }
      });

      source.addEventListener("presence", (event) => {
        if (!active) {
          return;
        }

        try {
          const payload = JSON.parse((event as MessageEvent<string>).data) as ChatPresenceStreamPayload;

          if (payload.presenceUsers) {
            setSyncedPresence({
              roomId,
              users: payload.presenceUsers
            });
          }
        } catch {
          // Ignore malformed presence events and keep the current user list.
        }
      });

      source.onerror = () => {
        if (!active || eventSource !== source) {
          return;
        }

        source.close();
        eventSource = null;
        startPollingFallback();
        scheduleReconnect();
      };
    }

    function resumeRealtimeConnection() {
      if (!active || document.visibilityState === "hidden") {
        return;
      }

      void refreshMessages();
      scheduleReconnect(true);
    }

    if ("EventSource" in window) {
      connectEventSource();
    } else {
      startPollingFallback();
    }

    window.addEventListener("online", resumeRealtimeConnection);
    document.addEventListener("visibilitychange", resumeRealtimeConnection);

    return () => {
      active = false;
      eventSource?.close();
      clearReconnectTimer();
      stopPollingFallback();
      window.removeEventListener("online", resumeRealtimeConnection);
      document.removeEventListener("visibilitychange", resumeRealtimeConnection);
    };
  }, [loadLatestMessages, performancePreferences.realtimeUpdatesEnabled, selectedRoomId]);

  useEffect(() => {
    if (state.status !== "success") {
      return;
    }

    const sheepStateTimer =
      state.intent === "sheep"
        ? window.setTimeout(() => {
            setSheepCooldownRemaining(sheepSettings.cooldownSeconds);
            setLocalStarBalance((balance) => Math.max(0, balance - effectiveSheepCostStars));
            setLocalSheepFreeThrowAvailable(false);
          }, 0)
        : null;
    const resetTimer = window.setTimeout(() => {
      setComposerBody("");
      setOpenMessageActionsId(null);
      setOpenModerationMessageId(null);
      closeComposerPanels();
      setReplyTarget(null);
      setEditingMessage(null);
      setMentionQuery(null);
    }, 0);
    const syncTimer = selectedRoomId
      ? window.setTimeout(() => {
          void loadLatestMessages(selectedRoomId);
        }, 0)
      : null;

    return () => {
      if (sheepStateTimer !== null) {
        window.clearTimeout(sheepStateTimer);
      }

      window.clearTimeout(resetTimer);

      if (syncTimer !== null) {
        window.clearTimeout(syncTimer);
      }
    };
  }, [
    closeComposerPanels,
    effectiveSheepCostStars,
    loadLatestMessages,
    sheepSettings.cooldownSeconds,
    state.intent,
    state.revision,
    state.status,
    selectedRoomId
  ]);

  useEffect(() => {
    const roomChanged = knownMessagesRoomIdRef.current !== selectedRoomId;
    const messageIds = visibleMessages.map((message) => message.id);
    const newMessageCount = roomChanged ? 0 : countNewChatMessageIds(knownMessageIdsRef.current, messageIds);

    knownMessagesRoomIdRef.current = selectedRoomId;
    knownMessageIdsRef.current = new Set(messageIds);

    if (roomChanged) {
      followLatestMessagesRef.current = true;
      setUnseenMessageCount(0);
      scrollToLatestMessage(true);
      return;
    }

    if (newMessageCount === 0) {
      return;
    }

    if (followLatestMessagesRef.current) {
      scrollToLatestMessage();
    } else {
      setUnseenMessageCount((count) => count + newMessageCount);
    }
  }, [scrollToLatestMessage, selectedRoomId, visibleMessages]);

  useEffect(() => {
    if (state.status !== "success" || !state.message || state.revision === undefined) {
      return;
    }

    const successRevision = state.revision;
    const dismissTimer = window.setTimeout(() => {
      setDismissedSuccessRevision(successRevision);
    }, 1_800);

    return () => {
      window.clearTimeout(dismissTimer);
    };
  }, [state.message, state.revision, state.status]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setLocalStarBalance(currentStarBalance);
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [currentStarBalance]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSheepCooldownRemaining(sheepRemainingCooldownSeconds);
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [sheepRemainingCooldownSeconds]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setLocalSheepFreeThrowAvailable(sheepFreeThrowAvailable);
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [sheepFreeThrowAvailable]);

  useEffect(() => {
    if (!sheepCooldownActive) {
      return;
    }

    const timer = window.setInterval(() => {
      setSheepCooldownRemaining((remaining) => Math.max(0, remaining - 1));
    }, 1000);

    return () => {
      window.clearInterval(timer);
    };
  }, [sheepCooldownActive]);

  useEffect(() => {
    if (!mobileLiveMode || typeof window === "undefined" || !window.visualViewport) {
      return;
    }

    const visualViewport = window.visualViewport;

    function updateKeyboardInset() {
      const keyboardInset = Math.max(0, window.innerHeight - visualViewport.height - visualViewport.offsetTop);

      document.documentElement.style.setProperty("--bc-mobile-keyboard-inset", `${Math.round(keyboardInset)}px`);
    }

    updateKeyboardInset();
    visualViewport.addEventListener("resize", updateKeyboardInset);
    visualViewport.addEventListener("scroll", updateKeyboardInset);

    return () => {
      visualViewport.removeEventListener("resize", updateKeyboardInset);
      visualViewport.removeEventListener("scroll", updateKeyboardInset);
      document.documentElement.style.removeProperty("--bc-mobile-keyboard-inset");
    };
  }, [mobileLiveMode]);

  function updateMentionQuery(body: string, caretIndex: number) {
    setMentionQuery(getActiveMentionQuery(body, caretIndex));
  }

  function handleComposerChange(event: ChangeEvent<HTMLTextAreaElement>) {
    setComposerBody(event.target.value);
    updateMentionQuery(event.target.value, event.target.selectionStart ?? event.target.value.length);
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) {
      return;
    }

    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  }

  function handleComposerCursorMove() {
    const textarea = textareaRef.current;

    if (!textarea) {
      setMentionQuery(null);
      return;
    }

    updateMentionQuery(textarea.value, textarea.selectionStart ?? textarea.value.length);
  }

  async function handleAttachmentChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];

    if (!file || !selectedRoomId || attachmentUploading) {
      event.target.value = "";
      return;
    }

    const uploadData = new FormData();
    uploadData.set("file", file);
    uploadData.set("roomId", selectedRoomId);
    setAttachmentUploading(true);
    closeComposerPanels();

    try {
      const response = await fetch("/api/chat/attachments", {
        body: uploadData,
        cache: "no-store",
        credentials: "same-origin",
        method: "POST"
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: unknown;
        message?: unknown;
        revision?: unknown;
        status?: unknown;
      };

      if (!response.ok || payload.status !== "success") {
        throw new Error(typeof payload.error === "string" ? payload.error : "Chat attachment could not be sent.");
      }

      setState({
        intent: "attachment",
        message: typeof payload.message === "string" ? payload.message : "Attachment sent.",
        revision: typeof payload.revision === "number" ? payload.revision : Date.now(),
        status: "success"
      });
    } catch (error) {
      setState({
        intent: "attachment",
        message: error instanceof Error ? error.message : "Chat attachment could not be sent.",
        status: "error"
      });
    } finally {
      event.target.value = "";
      setAttachmentUploading(false);
    }
  }

  function insertMention(displayName: string) {
    const textarea = textareaRef.current;
    const caretIndex = textarea?.selectionStart ?? composerBody.length;
    const result = replaceActiveMention(composerBody, caretIndex, displayName);

    setComposerBody(result.text);
    setMentionQuery(null);

    window.requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(result.caretIndex, result.caretIndex);
    });
  }

  function startReplyToMessage(message: PublicChatMessageRow) {
    setReplyTarget({
      id: message.id,
      body: message.body,
      kind: message.kind,
      mediaAlt: message.mediaAlt,
      deletedAt: message.deletedAt,
      authorDisplayName: message.authorDisplayName,
      starAmount: message.starAmount,
      starNote: message.starNote
    });
    setOpenMessageActionsId(null);
    setOpenModerationMessageId(null);
    textareaRef.current?.focus();
  }

  function startEditingChatMessage(message: PublicChatMessageRow) {
    setEditingMessage(message);
    setOpenMessageActionsId(null);
    setOpenModerationMessageId(null);
  }

  function confirmMessageRemoval(event: FormEvent<HTMLFormElement>, displayName: string) {
    if (!window.confirm(`Remove ${displayName}'s message from live chat? This action is recorded in the audit log.`)) {
      event.preventDefault();
    }
  }

  function confirmChatBan(event: FormEvent<HTMLFormElement>, displayName: string) {
    const durationValue = new FormData(event.currentTarget).get("duration");
    const durationLabel =
      inlineBanDurationOptions.find((option) => option.value === durationValue)?.label.toLowerCase() ?? "the selected duration";

    if (!window.confirm(`Ban ${displayName} from chat for ${durationLabel}? They will not be able to post during this ban.`)) {
      event.preventDefault();
    }
  }

  function handleComposerFocus() {
    if (!mobileLiveMode) {
      return;
    }

    const keepComposerVisible = () => {
      textareaRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
    };

    window.setTimeout(keepComposerVisible, 80);
    window.setTimeout(keepComposerVisible, 320);
  }

  const loadGifs = useCallback(async (query: string, offset = 0, append = false) => {
    const normalizedQuery = query.trim();

    if (!normalizedQuery) {
      setGifError("Enter a GIF search term.");
      return;
    }

    if (gifLoadingRef.current) {
      return;
    }

    gifLoadingRef.current = true;
    setGifLoading(true);
    setGifError(null);

    try {
      const params = new URLSearchParams({
        limit: "48",
        offset: String(offset),
        q: normalizedQuery
      });

      const response = await fetch(`/api/gifs/search?${params.toString()}`, {
        cache: "no-store"
      });
      const payload = (await response.json()) as { nextOffset?: number | null; results?: GifResult[]; error?: string };

      if (!response.ok) {
        throw new Error(payload.error ?? "GIF search failed.");
      }

      const nextGifs = payload.results ?? [];

      if (append) {
        setGifResults((currentResults) => {
          const seen = new Set(currentResults.map((gif) => gif.gifUrl.toLowerCase()));
          const uniqueNextGifs = nextGifs.filter((gif) => {
            const key = gif.gifUrl.toLowerCase();

            if (seen.has(key)) {
              return false;
            }

            seen.add(key);
            return true;
          });

          return [...currentResults, ...uniqueNextGifs];
        });
      } else {
        setGifResults(nextGifs);
        gifResultsViewportRef.current?.scrollTo({ top: 0 });
      }

      setGifLoadedQuery(normalizedQuery);
      setGifNextOffset(typeof payload.nextOffset === "number" ? payload.nextOffset : null);
      setGifError(nextGifs.length || append ? null : "No GIFs found.");

    } catch (error) {
      if (!append) {
        setGifResults([]);
        setGifNextOffset(null);
      }

      setGifError(error instanceof Error ? error.message : "GIF search failed.");
    } finally {
      gifLoadingRef.current = false;
      setGifLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!gifPanelOpen || gifResults.length || gifLoadingRef.current) {
      return;
    }

    const initialLoadTimer = window.setTimeout(() => {
      void loadGifs(gifQuery);
    }, 0);

    return () => window.clearTimeout(initialLoadTimer);
  }, [gifPanelOpen, gifQuery, gifResults.length, loadGifs]);

  async function searchGifs(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    await loadGifs(gifQuery);
  }

  function handleGifResultsScroll(event: UIEvent<HTMLDivElement>) {
    if (gifNextOffset === null || gifLoadingRef.current) {
      return;
    }

    const viewport = event.currentTarget;
    const remaining = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;

    if (remaining <= 220) {
      void loadGifs(gifLoadedQuery || gifQuery, gifNextOffset, true);
    }
  }

  function renderStarsForm(className?: string, compactStarForm = false) {
    if (!selectedRoom || visibleRoom?.type !== "live") {
      return null;
    }

    return (
      <form
        action={formAction}
        className={cn(
          "grid gap-3 rounded-md border border-bc-acid/25 bg-bc-acid/10 p-3",
          compactStarForm && "gap-2 p-2",
          className
        )}
      >
        <input name="intent" type="hidden" value="stars" />
        <input name="roomId" type="hidden" value={selectedRoom.id} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Star className="h-5 w-5 fill-bc-acid text-bc-acid" aria-hidden="true" />
            <span className="font-black">Send stars</span>
            <Badge tone="acid">{localStarBalance.toLocaleString("en-GB")} available</Badge>
          </div>
          <ButtonLink href="/account/rewards" size="sm" variant="dark">
            Buy stars
          </ButtonLink>
        </div>
        <div className={cn("grid gap-2 sm:grid-cols-[140px_1fr_auto]", compactStarForm && "grid-cols-[minmax(0,1fr)_auto]")}>
          <select
            aria-label="Star amount"
            className={cn(
              "min-h-10 min-w-0 rounded-md border border-bc-line bg-bc-ink px-3 py-2 text-sm text-white",
              compactStarForm && "min-h-8 px-2 py-1 text-xs"
            )}
            name="amount"
          >
            {liveStarSendAmounts.map((amount) => (
              <option key={amount} value={amount}>
                {amount} stars
              </option>
            ))}
          </select>
          <input
            className={cn(
              "min-h-10 min-w-0 rounded-md border border-bc-line bg-bc-ink px-3 py-2 text-sm text-white",
              compactStarForm && "min-h-8 px-2 py-1 text-xs",
              compactStarForm && "col-span-full sm:col-auto"
            )}
            maxLength={160}
            name="note"
            placeholder="Optional stream alert message"
          />
          <Button
            className={cn("min-w-0 px-3", compactStarForm && "min-h-8 px-2 text-xs")}
            disabled={pending || roomLockedForUser || localStarBalance < liveStarSendAmounts[0]}
            type="submit"
            variant="primary"
          >
            <Star className={cn("h-4 w-4", compactStarForm && "h-3.5 w-3.5")} aria-hidden="true" />
            Send
          </Button>
        </div>
      </form>
    );
  }

  return (
    <section className={cn("relative min-h-0 min-w-0 max-w-full overflow-hidden rounded-md border border-bc-line bg-bc-panel lg:overflow-visible", className)}>
      {showPresenceRail ? (
        <ChatPresenceRail
          availableThrowSprites={availableThrowSprites}
          currentUserCanThrowSheep={currentUserCanThrowSheep}
          currentUserCanStartRaveWars={currentUserCanStartRaveWars}
          currentUserId={currentUser?.id ?? null}
          defaultThrowSprite={defaultThrowSprite}
          formAction={formAction}
          open={presenceRailOpen}
          pending={pending}
          raveWarDisabledReason={raveWarDisabledReason}
          raveWarStatusLabel={raveWarStatusLabel}
          roleDisplayLabels={roleDisplayLabels}
          roomId={selectedRoom?.id ?? null}
          roomLockedForUser={roomLockedForUser}
          sheepThrowDisabledReason={sheepThrowDisabledReason}
          sheepThrowStatusLabel={sheepThrowStatusLabel}
          users={visiblePresence}
          onToggle={() => setPresenceRailOpen((open) => !open)}
        />
      ) : null}
      <div className="relative isolate flex h-full min-h-0 min-w-0 max-w-full flex-col overflow-hidden rounded-[inherit] bg-inherit">
      <SeasonalChatBackground composerRef={seasonalComposerRef} />
      {!hideHeader ? (
        <div className={cn("shrink-0 border-b border-bc-line p-4", mobileLiveMode && "p-3")}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <Badge tone={visibleRoom ? roomTone(visibleRoom.type) : "muted"}>{visibleRoom?.type ?? "Chat"}</Badge>
              <h2 className={cn("mt-3 font-black", compact ? "text-xl" : "text-2xl", mobileLiveMode && "mt-2 text-lg")}>
                {visibleRoom?.name ?? "Chat rooms"}
              </h2>
              <p className={cn("mt-1 text-sm text-bc-muted", mobileLiveMode && "text-xs lg:text-sm")}>
                {visibleRoom ? `${visibleMessages.length} visible messages in #${visibleRoom.slug}.` : "Create rooms from admin to start chat."}
              </p>
              {visibleRoom?.lockedAt || visibleRoom?.slowModeSeconds ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  {visibleRoom.lockedAt ? (
                    <Badge className="gap-1" tone="pink">
                      <Lock className="h-3 w-3" aria-hidden="true" />
                      Locked
                    </Badge>
                  ) : null}
                  {visibleRoom.slowModeSeconds > 0 ? (
                    <Badge className="gap-1" tone="amber">
                      <Timer className="h-3 w-3" aria-hidden="true" />
                      {slowModeLabel(visibleRoom.slowModeSeconds)}
                    </Badge>
                  ) : null}
                </div>
              ) : null}
            </div>
            {currentUser ? (
              <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
                <Badge tone="acid">{currentUser.displayName}</Badge>
                {visibleRoleBadges(currentUser.roles).map((role) => (
                  <Badge key={role} tone={roleBadgeTone(role)}>
                    {roleDisplayName(role, roleDisplayLabels)}
                  </Badge>
                ))}
              </div>
            ) : null}
          </div>

          {showRoomLinks && rooms.length ? (
            <nav className="mt-4 flex flex-wrap gap-2">
              {rooms.map((room) => (
                <Link
                  className={`rounded-md border px-3 py-2 text-sm font-semibold transition ${
                    selectedRoom?.id === room.id
                      ? "border-bc-electric/45 bg-bc-electric/10 text-white"
                      : "border-bc-line bg-bc-ink text-bc-muted hover:text-white"
                  }`}
                  href={`/chat?room=${room.slug}`}
                  key={room.id}
                >
                  #{room.slug}
                </Link>
              ))}
            </nav>
          ) : null}
        </div>
      ) : null}

      <div
        className={cn(
          compact ? "max-h-[380px]" : "max-h-[560px]",
          "min-h-0 w-full max-w-full overflow-y-auto overflow-x-hidden p-4",
          messagesClassName
        )}
        data-testid="chat-message-list"
        onScroll={handleMessagesScroll}
        ref={messagesViewportRef}
      >
        <div className="space-y-3">
          {visibleMessages.map((message) => {
            const mediaSize = imageSize(message.mediaWidth, message.mediaHeight);
            const canReportMessage = Boolean(currentUser && message.authorUserId && currentUser.id !== message.authorUserId);
            const canMessageAuthor = Boolean(currentUser && message.authorUserId && currentUser.id !== message.authorUserId);
            const canUseMessageActions = Boolean(currentUser && selectedRoom && !message.deletedAt);
            const canEditOwnMessage = canEditChatMessage({
              authorUserId: message.authorUserId,
              currentUserId: currentUser?.id,
              deletedAt: message.deletedAt,
              kind: message.kind
            });
            const canModerateMessage = Boolean(canUseMessageActions && currentUserCanModerate);
            const canBanMessageAuthor = Boolean(canModerateMessage && message.authorUserId && message.authorUserId !== currentUser?.id);
            const canThrowAtMessageAuthor = Boolean(
              canUseMessageActions &&
                currentUserCanThrowSheep &&
                message.authorUserId &&
                message.authorUserId !== currentUser?.id &&
                onlinePresenceUserIds.has(message.authorUserId)
            );
            const canStartRaveWarAtMessageAuthor = Boolean(
              canUseMessageActions &&
                currentUserCanStartRaveWars &&
                message.authorUserId &&
                message.authorUserId !== currentUser?.id &&
                onlinePresenceUserIds.has(message.authorUserId)
            );
            const messageActionsOpen = openMessageActionsId === message.id;
            const moderationMenuOpen = openModerationMessageId === message.id;
            const editingThisMessage = editingMessage?.id === message.id;
            const isCustomAssetMessage = (message.kind === "sticker" || message.kind === "emoji") && Boolean(message.mediaUrl);
            const isImageAttachment = message.kind === "attachment-image" && Boolean(message.mediaUrl);
            const isFileAttachment = message.kind === "attachment-file" && Boolean(message.mediaUrl);
            const visibleReactionSummaries = message.reactions
              .filter((reaction) => reaction.count > 0)
              .map((summary) => ({
                option: chatReactionOptions.find((option) => option.key === summary.key),
                summary
              }))
              .filter((reaction): reaction is { option: (typeof chatReactionOptions)[number]; summary: (typeof message.reactions)[number] } =>
                Boolean(reaction.option)
              );

            if (message.kind === "sheep" || message.kind === "rave-war") {
              const isRaveWarToast = message.kind === "rave-war";
              const ToastIcon = isRaveWarToast ? Swords : Sparkles;

              return (
                <article
                  className={cn(
                    "mx-auto max-w-[92%] scroll-mt-24 rounded-full border px-3 py-2 text-center text-xs font-black text-white",
                    isRaveWarToast
                      ? "border-bc-electric/35 bg-bc-electric/10 shadow-[0_0_22px_rgba(0,213,255,0.12)]"
                      : "border-bc-amber/35 bg-bc-amber/10 shadow-[0_0_22px_rgba(255,176,32,0.12)]",
                    mobileLiveMode && "max-w-full bg-black/35 px-2 py-1.5 backdrop-blur-sm"
                  )}
                  id={`chat-message-${message.id}`}
                  key={message.id}
                >
                  <div className="flex min-w-0 items-center justify-center gap-2">
                    <ToastIcon
                      className={cn("h-3.5 w-3.5 shrink-0", isRaveWarToast ? "text-bc-electric" : "text-bc-amber")}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 break-words">{message.body}</span>
                    <span className="shrink-0 text-[10px] font-semibold text-bc-muted">{formatTime(message.createdAt)}</span>
                  </div>
                </article>
              );
            }

            return (
              <article
                className={cn(
                  "min-w-0 scroll-mt-24 overflow-hidden rounded-md border border-bc-line bg-bc-ink p-3 target:border-bc-electric target:shadow-[0_0_0_1px_rgba(0,213,255,0.45)]",
                  mobileLiveMode && "border-white/10 bg-black/35 p-2 backdrop-blur-sm lg:bg-black/25 lg:p-2.5 lg:backdrop-blur-none"
                )}
                id={`chat-message-${message.id}`}
                key={message.id}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={cn(
                        "grid h-7 w-7 shrink-0 place-items-center overflow-hidden rounded-md border border-bc-line bg-bc-panel text-xs font-black text-bc-electric",
                        mobileLiveMode && "h-6 w-6 text-[10px] lg:h-7 lg:w-7 lg:text-xs"
                      )}
                    >
                      {message.authorAvatarUrl ? (
                        <Image
                          alt=""
                          className="h-full w-full object-cover"
                          height={28}
                          src={message.authorAvatarUrl}
                          unoptimized
                          width={28}
                        />
                      ) : (
                        authorInitial(message.authorDisplayName)
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span className="min-w-0 break-words font-semibold">{message.authorDisplayName}</span>
                        {visibleRoleBadges(message.authorRoles).map((role) => (
                          <Badge className="py-0.5" key={role} tone={roleBadgeTone(role)}>
                            {roleDisplayName(role, roleDisplayLabels)}
                          </Badge>
                        ))}
                      </div>
                      {visibleReactionSummaries.length ? (
                        <div
                          aria-label="Message reactions"
                          className={cn("mt-1 flex min-h-4 flex-wrap items-center gap-2", mobileLiveMode && "mt-0.5 gap-1.5")}
                        >
                          {visibleReactionSummaries.map(({ option, summary }) => (
                            <span
                              className={cn(
                                "inline-flex items-center gap-0.5 text-[11px] font-black leading-none text-bc-muted",
                                summary.reacted && "text-bc-electric",
                                mobileLiveMode && "text-[10px]"
                              )}
                              key={summary.key}
                              title={`${option.label}: ${summary.count.toLocaleString("en-GB")}`}
                            >
                              <span aria-hidden="true">{option.icon}</span>
                              <span>{summary.count.toLocaleString("en-GB")}</span>
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </div>
                  <div className="ml-auto flex shrink-0 items-center gap-1">
                    <span className="text-xs text-bc-muted">{formatTime(message.createdAt)}</span>
                    {message.editedAt ? <span className="text-[10px] font-semibold text-bc-muted">(edited)</span> : null}
                    {canUseMessageActions ? (
                      <button
                        aria-expanded={messageActionsOpen}
                        aria-label={`Open actions for ${message.authorDisplayName}'s message`}
                        className={cn(
                          "bc-focus-ring inline-grid h-6 w-6 place-items-center rounded-full border text-white transition",
                          messageActionsOpen
                            ? "border-bc-electric/60 bg-bc-electric/15"
                            : "border-bc-line bg-bc-panel hover:border-bc-electric/60"
                        )}
                        onClick={() => {
                          setOpenMessageActionsId(messageActionsOpen ? null : message.id);
                          setOpenModerationMessageId(null);
                        }}
                        title="Message actions"
                        type="button"
                      >
                        <Plus className={cn("h-3.5 w-3.5 transition", messageActionsOpen && "rotate-45")} aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                </div>

                {message.replyTo ? (
                  <div className="mt-2 rounded-md border-l-2 border-bc-electric/70 bg-bc-panel/70 px-2 py-1.5 text-xs">
                    <div className="flex min-w-0 items-center gap-1 font-black text-bc-electric">
                      <Reply className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">Replying to {message.replyTo.authorDisplayName}</span>
                    </div>
                    <p className="mt-1 max-h-10 overflow-hidden break-words text-bc-muted">
                      {chatMessagePreviewText(message.replyTo)}
                    </p>
                  </div>
                ) : null}

                {editingThisMessage ? (
                  <form action={formAction} className="mt-3 grid gap-2 rounded-md border border-bc-electric/30 bg-bc-electric/10 p-2">
                    <input name="intent" type="hidden" value="edit-message" />
                    <input name="roomId" type="hidden" value={selectedRoom?.id ?? message.roomId} />
                    <input name="messageId" type="hidden" value={message.id} />
                    <textarea
                      aria-label="Edit message"
                      className="min-h-20 w-full resize-none rounded-md border border-bc-line bg-bc-ink px-3 py-2 text-sm text-white outline-none transition placeholder:text-bc-muted focus:border-bc-electric focus:ring-2 focus:ring-bc-electric/20"
                      defaultValue={message.body}
                      maxLength={500}
                      name="body"
                      required
                    />
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button
                        className="min-h-8 px-2 text-[11px]"
                        disabled={pending}
                        onClick={() => setEditingMessage(null)}
                        size="sm"
                        type="button"
                        variant="ghost"
                      >
                        Cancel
                      </Button>
                      <Button className="min-h-8 px-2 text-[11px]" disabled={pending || roomLockedForUser} size="sm" type="submit">
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        Save edit
                      </Button>
                    </div>
                  </form>
                ) : message.kind === "stars" ? (
                  <div className="mt-3 rounded-md border border-bc-acid/30 bg-bc-acid/10 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Star className="h-5 w-5 fill-bc-acid text-bc-acid" aria-hidden="true" />
                      <ChatEffectText
                        animationsEnabled={performancePreferences.animationsEnabled}
                        body={`${(message.starAmount ?? 0).toLocaleString("en-GB")} stars`}
                        className="!mt-0 text-xl font-black text-bc-acid"
                        effectId="legend"
                        particlesEnabled={performancePreferences.particlesEnabled}
                      />
                      <Badge tone="acid">Stream support</Badge>
                    </div>
                    {message.starNote ? <p className="mt-2 whitespace-pre-wrap break-words text-sm text-white">{message.starNote}</p> : null}
                  </div>
                ) : isImageAttachment ? (
                  <div className="mt-3">
                    <Image
                      alt={message.mediaAlt ?? "Chat image attachment"}
                      className={`h-auto w-auto max-w-full rounded-md border border-bc-line object-contain ${compact ? "max-h-40" : "max-h-72"}`}
                      height={mediaSize.height}
                      onLoad={() => scrollToLatestMessage()}
                      sizes={compact ? "320px" : "520px"}
                      src={message.mediaUrl ?? ""}
                      unoptimized
                      width={mediaSize.width}
                    />
                  </div>
                ) : isFileAttachment ? (
                  <a
                    className="bc-focus-ring mt-3 flex min-w-0 items-center gap-3 rounded-md border border-bc-electric/35 bg-bc-electric/10 p-3 text-white hover:border-bc-electric/70"
                    download={message.mediaAlt ?? "chat-attachment.zip"}
                    href={message.mediaUrl ?? "#"}
                  >
                    <FileArchive className="h-8 w-8 shrink-0 text-bc-electric" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-black">{message.mediaAlt ?? "ZIP attachment"}</span>
                      <span className="mt-0.5 block text-[11px] font-semibold text-bc-muted">Available until this chat is cleared</span>
                    </span>
                    <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </a>
                ) : message.kind === "gif" && message.mediaUrl ? (
                  <div className="mt-3">
                    <Image
                      alt={message.mediaAlt ?? message.body}
                      className={`h-auto w-auto max-w-full rounded-md border border-bc-line object-contain ${compact ? "max-h-40" : "max-h-72"}`}
                      data-chat-media-motion={performancePreferences.animatedMediaEnabled ? "animated" : "preview"}
                      height={mediaSize.height}
                      onLoad={() => scrollToLatestMessage()}
                      sizes={compact ? "320px" : "520px"}
                      src={
                        performancePreferences.animatedMediaEnabled
                          ? message.mediaUrl
                          : message.mediaPreviewUrl ?? message.mediaUrl
                      }
                      unoptimized
                      width={mediaSize.width}
                    />
                  </div>
                ) : isCustomAssetMessage ? (
                  <div className="mt-3">
                    <Image
                      alt={message.mediaAlt ?? message.body}
                      className={`h-auto w-auto max-w-full object-contain ${
                        message.kind === "emoji" ? "max-h-20" : compact ? "max-h-36" : "max-h-56"
                      }`}
                      data-chat-media-motion={performancePreferences.animatedMediaEnabled ? "animated" : "visible"}
                      height={message.kind === "emoji" ? 96 : 240}
                      onLoad={() => scrollToLatestMessage()}
                      sizes={message.kind === "emoji" ? "96px" : compact ? "220px" : "320px"}
                      src={message.mediaPreviewUrl ?? message.mediaUrl ?? ""}
                      unoptimized
                      width={message.kind === "emoji" ? 96 : 240}
                    />
                  </div>
                ) : (
                  <ChatEffectText
                    animationsEnabled={performancePreferences.animationsEnabled}
                    body={message.body}
                    effectId={message.effectId}
                    particlesEnabled={performancePreferences.particlesEnabled}
                  />
                )}

                {messageActionsOpen && selectedRoom ? (
                  <div className="mt-2 space-y-2 rounded-md border border-bc-line bg-bc-panel/85 p-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        className={messageActionButtonClass}
                        onClick={() => startReplyToMessage(message)}
                        type="button"
                      >
                        <Reply className="h-3.5 w-3.5" aria-hidden="true" />
                        Reply
                      </button>

                      {canMessageAuthor ? (
                        <Link
                          className={messageActionButtonClass}
                          href={`/account/messages?user=${encodeURIComponent(message.authorUserId ?? "")}`}
                        >
                          <MessageSquare className="h-3.5 w-3.5 text-bc-electric" aria-hidden="true" />
                          Message
                        </Link>
                      ) : null}

                      {canStartRaveWarAtMessageAuthor ? (
                        <form action={formAction} className="inline-flex">
                          <input name="intent" type="hidden" value="rave-war" />
                          <input name="roomId" type="hidden" value={selectedRoom.id} />
                          <input name="targetUserId" type="hidden" value={message.authorUserId ?? ""} />
                          <button
                            className={messageActionButtonClass}
                            disabled={pending || roomLockedForUser || Boolean(raveWarDisabledReason)}
                            title={raveWarDisabledReason ?? `Start a private Rave War for ${raveWarStatusLabel}`}
                            type="submit"
                          >
                            <Swords className="h-3.5 w-3.5 text-bc-electric" aria-hidden="true" />
                            Rave War
                          </button>
                        </form>
                      ) : null}

                      {canThrowAtMessageAuthor ? (
                        <form action={formAction} className="inline-flex flex-wrap items-center gap-1.5">
                          <input name="intent" type="hidden" value="sheep" />
                          <input name="roomId" type="hidden" value={selectedRoom.id} />
                          <input name="messageId" type="hidden" value={message.id} />
                          {availableThrowSprites.length > 1 ? (
                            <select
                              className="min-h-7 max-w-[9rem] rounded-md border border-bc-line bg-bc-ink px-2 text-xs font-black text-white"
                              defaultValue={defaultThrowSprite?.id}
                              disabled={pending || roomLockedForUser || Boolean(sheepThrowDisabledReason)}
                              name="throwSpriteId"
                              title="Choose what to throw"
                            >
                              {availableThrowSprites.map((sprite) => (
                                <option key={sprite.id} value={sprite.id}>
                                  {sprite.label}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input name="throwSpriteId" type="hidden" value={defaultThrowSprite?.id ?? "sheep"} />
                          )}
                          <button
                            className={messageActionButtonClass}
                            disabled={pending || roomLockedForUser || Boolean(sheepThrowDisabledReason)}
                            title={sheepThrowDisabledReason ?? `Throw for ${sheepThrowCostLabel}`}
                            type="submit"
                          >
                            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                            {availableThrowSprites.length > 1 ? "Throw" : `Throw ${(defaultThrowSprite?.label ?? "sheep").toLowerCase()}`}
                            <span
                              className={cn(
                                "rounded-full px-1.5 py-0.5 text-[10px] font-black",
                                sheepThrowDisabledReason ? "bg-bc-muted/15 text-bc-muted" : "bg-bc-acid/15 text-bc-acid"
                              )}
                            >
                              {sheepThrowStatusLabel}
                            </span>
                          </button>
                        </form>
                      ) : null}

                      {canEditOwnMessage ? (
                        <button
                          className={messageActionButtonClass}
                          onClick={() => startEditingChatMessage(message)}
                          type="button"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          Edit
                        </button>
                      ) : null}
                    </div>
                    <div>
                      <p className="text-[11px] font-black uppercase text-bc-muted">Reactions</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1">
                        {chatReactionOptions.map((reaction) => {
                          const summary = message.reactions.find((item) => item.key === reaction.key);
                          const count = summary?.count ?? 0;

                          return (
                            <form action={formAction} key={reaction.key}>
                              <input name="intent" type="hidden" value="reaction" />
                              <input name="roomId" type="hidden" value={selectedRoom.id} />
                              <input name="messageId" type="hidden" value={message.id} />
                              <input name="reactionKey" type="hidden" value={reaction.key} />
                              <button
                                aria-label={reaction.label}
                                className={`bc-focus-ring inline-flex min-h-7 items-center gap-1 rounded-full border px-1.5 text-xs transition disabled:opacity-50 ${
                                  summary?.reacted
                                    ? "border-bc-electric/60 bg-bc-electric/15 text-white"
                                    : "border-bc-line bg-bc-ink text-bc-muted hover:border-bc-electric/50 hover:text-white"
                                }`}
                                disabled={pending || roomLockedForUser}
                                title={reaction.label}
                                type="submit"
                              >
                                <span aria-hidden="true">{reaction.icon}</span>
                                {count > 0 ? <span className="text-xs font-semibold">{count}</span> : null}
                              </button>
                            </form>
                          );
                        })}
                      </div>
                    </div>

                    {canReportMessage ? (
                      <form action={formAction} className="flex flex-wrap items-center gap-1.5 border-t border-bc-line pt-2">
                        <input name="intent" type="hidden" value="report" />
                        <input name="roomId" type="hidden" value={selectedRoom.id} />
                        <input name="messageId" type="hidden" value={message.id} />
                        <input name="reportNotes" type="hidden" value="Reported from the live chat action menu." />
                        <select
                          aria-label="Report reason"
                          className="min-h-8 min-w-0 flex-1 rounded-md border border-bc-line bg-bc-ink px-2 py-1 text-xs text-white"
                          defaultValue="spam"
                          name="reason"
                        >
                          {reportReasonOptions.map((reason) => (
                            <option key={reason} value={reason}>
                              {reason}
                            </option>
                          ))}
                        </select>
                        <Button className="min-h-8 px-2 text-[11px]" disabled={pending} size="sm" type="submit" variant="dark">
                          <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                          Report user
                        </Button>
                      </form>
                    ) : null}

                    {canModerateMessage ? (
                      <div className="border-t border-bc-line pt-2">
                        <button
                          aria-controls={`message-moderation-${message.id}`}
                          aria-expanded={moderationMenuOpen}
                          className={cn(
                            messageActionButtonClass,
                            "w-full justify-between border-bc-amber/35 bg-bc-amber/5 text-bc-amber hover:border-bc-amber/70"
                          )}
                          onClick={() => setOpenModerationMessageId(moderationMenuOpen ? null : message.id)}
                          type="button"
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                            Moderation
                          </span>
                          <ChevronRight
                            className={cn("h-3.5 w-3.5 transition", moderationMenuOpen && "rotate-90")}
                            aria-hidden="true"
                          />
                        </button>

                        {moderationMenuOpen ? (
                          <div
                            aria-label={`Moderation actions for ${message.authorDisplayName}'s message`}
                            className="mt-2 grid gap-2 rounded-md border border-bc-amber/25 bg-black/25 p-2"
                            id={`message-moderation-${message.id}`}
                            role="group"
                          >
                            <p className="text-[11px] font-semibold text-bc-amber">
                              Restricted actions. You will be asked to confirm before anything changes.
                            </p>
                            <form
                              action={formAction}
                              className="flex flex-wrap items-center gap-1.5"
                              onSubmit={(event) => confirmMessageRemoval(event, message.authorDisplayName)}
                            >
                              <input name="intent" type="hidden" value="delete-message" />
                              <input name="roomId" type="hidden" value={selectedRoom.id} />
                              <input name="messageId" type="hidden" value={message.id} />
                              <Button className="min-h-8 px-2 text-[11px]" disabled={pending} size="sm" type="submit" variant="pink">
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                Remove message
                              </Button>
                            </form>

                            {canBanMessageAuthor ? (
                              <form
                                action={formAction}
                                className="grid gap-1.5 border-t border-bc-line pt-2"
                                onSubmit={(event) => confirmChatBan(event, message.authorDisplayName)}
                              >
                                <input name="intent" type="hidden" value="ban-user" />
                                <input name="roomId" type="hidden" value={selectedRoom.id} />
                                <input name="targetUserId" type="hidden" value={message.authorUserId ?? ""} />
                                <div className="grid gap-1.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                                  <select
                                    aria-label="Ban duration"
                                    className="min-h-8 min-w-0 rounded-md border border-bc-line bg-bc-ink px-2 py-1 text-xs text-white"
                                    defaultValue="24h"
                                    name="duration"
                                  >
                                    {inlineBanDurationOptions.map((duration) => (
                                      <option key={duration.value} value={duration.value}>
                                        {duration.label}
                                      </option>
                                    ))}
                                  </select>
                                  <select
                                    aria-label="Ban reason"
                                    className="min-h-8 min-w-0 rounded-md border border-bc-line bg-bc-ink px-2 py-1 text-xs text-white"
                                    defaultValue="spam"
                                    name="banReason"
                                  >
                                    {reportReasonOptions.map((reason) => (
                                      <option key={reason} value={reason}>
                                        {reason}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <input
                                  className="min-h-8 min-w-0 rounded-md border border-bc-line bg-bc-ink px-2 py-1 text-xs text-white"
                                  maxLength={160}
                                  name="banNotes"
                                  placeholder="Optional moderation note"
                                />
                                <Button className="min-h-8 px-2 text-[11px]" disabled={pending} size="sm" type="submit" variant="dark">
                                  <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                                  Ban user from chat
                                </Button>
                              </form>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </article>
            );
          })}
          {!visibleMessages.length ? (
            <div className="grid min-h-40 place-items-center rounded-md border border-dashed border-bc-line bg-bc-ink p-6 text-center">
              <div>
                <MessageSquare className="mx-auto h-7 w-7 text-bc-electric" aria-hidden="true" />
                <p className="mt-3 text-sm text-bc-muted">
                  {visibleRoom ? "No messages yet. Start the room off." : "No chat rooms are configured yet."}
                </p>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {unseenMessageCount > 0 ? (
        <div aria-live="polite" className="shrink-0 border-t border-bc-line bg-bc-panel/95 px-2 py-1.5 text-center">
          <button
            className="bc-focus-ring inline-flex min-h-8 items-center gap-1.5 rounded-full border border-bc-electric/45 bg-bc-electric/10 px-3 text-xs font-black text-bc-electric transition hover:border-bc-electric hover:bg-bc-electric/20 hover:text-white"
            onClick={jumpToLatestMessages}
            type="button"
          >
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            {unseenMessageCount.toLocaleString("en-GB")} new {unseenMessageCount === 1 ? "message" : "messages"}
          </button>
        </div>
      ) : null}

      <div
        data-chat-composer
        ref={seasonalComposerRef}
        className={cn(
          "shrink-0 border-t border-bc-line p-4",
          mobileLiveMode &&
            "sticky bottom-0 z-30 max-h-[38dvh] overflow-y-auto bg-bc-panel/95 p-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom)+var(--bc-mobile-keyboard-inset,0px))] backdrop-blur-md lg:static lg:max-h-none lg:overflow-visible lg:bg-transparent lg:p-3 lg:backdrop-blur-none"
        )}
      >
        {showActionFeedback ? (
          <div
            aria-live="polite"
            className={`mb-2 rounded-md border p-2 text-xs ${
              state.status === "error"
                ? "border-bc-pink/30 bg-bc-pink/10 text-bc-pink"
                : "border-bc-acid/30 bg-bc-acid/10 text-bc-acid"
            }`}
          >
            {state.message}
          </div>
        ) : null}

        {currentUser && selectedRoom ? (
          <div className={cn("grid gap-3", mobileLiveMode && "gap-2")}>
            {roomLockedForUser ? (
              <div className="rounded-md border border-bc-pink/30 bg-bc-pink/10 p-2 text-xs text-bc-pink">
                This chat room is locked by moderation.
              </div>
            ) : null}
            <form action={formAction} className={cn("grid gap-3", mobileLiveMode && "gap-2 lg:gap-3")}>
              <input name="intent" type="hidden" value="text" />
              <input name="roomId" type="hidden" value={selectedRoom.id} />
              {activeReplyTarget ? <input name="replyToMessageId" type="hidden" value={activeReplyTarget.id} /> : null}
              {activeReplyTarget ? (
                <div className="rounded-md border border-bc-electric/35 bg-bc-electric/10 px-2 py-1.5 text-xs">
                  <div className="flex min-w-0 items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5 font-black text-bc-electric">
                      <Reply className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">Replying to {activeReplyTarget.authorDisplayName}</span>
                    </div>
                    <button
                      aria-label="Cancel reply"
                      className="bc-focus-ring inline-grid h-6 w-6 shrink-0 place-items-center rounded-full border border-bc-line bg-bc-panel text-bc-muted transition hover:text-white"
                      onClick={() => setReplyTarget(null)}
                      type="button"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                  <p className="mt-1 max-h-10 overflow-hidden break-words text-bc-muted">{chatMessagePreviewText(activeReplyTarget)}</p>
                </div>
              ) : null}
              <textarea
                className={cn(
                  "min-h-24 min-w-0 resize-y rounded-md border border-bc-line bg-bc-ink px-3 py-2 text-sm text-white",
                  mobileLiveMode && "min-h-9 max-h-14 resize-none px-2 py-1 text-xs lg:min-h-16 lg:max-h-24 lg:px-3 lg:py-2 lg:text-sm"
                )}
                maxLength={500}
                name="body"
                onChange={handleComposerChange}
                onClick={handleComposerCursorMove}
                onFocus={handleComposerFocus}
                onKeyDown={handleComposerKeyDown}
                onKeyUp={handleComposerCursorMove}
                onSelect={handleComposerCursorMove}
                placeholder={`Message #${visibleRoom?.slug ?? selectedRoom.slug}`}
                ref={textareaRef}
                disabled={roomLockedForUser}
                required
                value={composerBody}
              />
              {filteredMentionSuggestions.length ? (
                <div className="grid gap-1 rounded-md border border-bc-line bg-bc-ink p-1.5">
                  <div className="flex items-center gap-1 px-1 text-[11px] font-black uppercase text-bc-muted">
                    <AtSign className="h-3.5 w-3.5" aria-hidden="true" />
                    Mentions
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {filteredMentionSuggestions.map((suggestion) => (
                      <button
                        className="bc-focus-ring inline-flex min-h-7 min-w-0 items-center gap-1 rounded-full border border-bc-line bg-bc-panel px-2 text-xs font-black text-white transition hover:border-bc-electric/60"
                        key={`${suggestion.userId ?? "guest"}-${suggestion.token}`}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => insertMention(suggestion.displayName)}
                        title={`Mention ${suggestion.displayName}`}
                        type="button"
                      >
                        <AtSign className="h-3 w-3 shrink-0 text-bc-electric" aria-hidden="true" />
                        <span className="truncate">{suggestion.displayName}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
              {composerBody.trim() && selectedEffectId ? (
                <div className={cn("rounded-md border border-bc-line bg-bc-ink px-3 py-2", mobileLiveMode && "max-h-16 overflow-hidden px-2 py-1.5 lg:max-h-none lg:px-3 lg:py-2")}>
                  <div className="text-xs font-semibold uppercase text-bc-muted">Preview</div>
                  <ChatEffectText
                    animationsEnabled={performancePreferences.animationsEnabled}
                    body={composerBody}
                    className="mt-2"
                    effectId={selectedEffectId}
                    particlesEnabled={performancePreferences.particlesEnabled}
                  />
                </div>
              ) : null}
              <div
                className={cn(
                  "flex flex-wrap items-center justify-between gap-3",
                  mobileLiveMode &&
                    "sticky bottom-0 z-20 -mx-1.5 -mb-1.5 border-t border-bc-line bg-bc-panel/90 px-1.5 py-1 backdrop-blur-md lg:static lg:m-0 lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none"
                )}
              >
                <p className={cn("text-xs text-bc-muted", mobileLiveMode && "hidden lg:block")}>
                  Press Enter to send message. Shift+Enter for line break.
                </p>
                <div
                  className={cn(
                    "flex w-full min-w-0 flex-wrap justify-start gap-2 sm:w-auto sm:justify-end",
                    mobileLiveMode &&
                      "grid w-full max-w-full grid-cols-[minmax(0,1fr)_2rem_minmax(4.5rem,auto)] gap-1 overflow-hidden pb-0 lg:w-auto lg:flex lg:flex-wrap lg:gap-2 lg:overflow-visible",
                    mobileLiveMode && currentUserCanThrowSheep && "grid-cols-[minmax(0,1fr)_2rem_2rem_minmax(4.5rem,auto)]"
                  )}
                >
                  <ChatEffectSelector
                    className={cn(
                      "text-[10px] sm:text-xs",
                      mobileLiveMode && "!w-full !flex-auto lg:!w-[8.5rem] lg:!flex-none lg:text-xs"
                    )}
                    disabled={roomLockedForUser}
                    onChange={setSelectedEffectId}
                    selectedEffectId={selectedEffectId}
                    userRoles={currentUser.roles}
                  />
                  <Button
                    aria-expanded={composerToolsOpen}
                    aria-label="Open chat tools"
                    className={cn("h-8 min-h-8 w-8 shrink-0 px-0 text-[0px]", mobileLiveMode && "lg:h-8 lg:w-8 lg:px-0")}
                    disabled={roomLockedForUser && !currentUserCanClearChat}
                    onClick={() => {
                      if (composerToolsOpen || gifPanelOpen || assetPanelOpen || starsPanelOpen) {
                        closeComposerPanels();
                        return;
                      }

                      setComposerToolsOpen(true);
                    }}
                    type="button"
                    variant={composerToolsOpen ? "dark" : "ghost"}
                  >
                    <Plus className={cn("h-3.5 w-3.5 shrink-0 transition", composerToolsOpen && "rotate-45")} aria-hidden="true" />
                    <span className="sr-only">Chat tools</span>
                  </Button>
                  {currentUserCanThrowSheep ? (
                    <Button
                      aria-label="Throw to online users"
                      className="h-8 min-h-8 w-8 shrink-0 px-0"
                      data-chat-throw-button
                      disabled={pending || roomLockedForUser}
                      onClick={() => {
                        closeComposerPanels();
                        setThrowPickerOpen(true);
                      }}
                      title="Throw to online users"
                      type="button"
                      variant="ghost"
                    >
                      <Target className="h-3.5 w-3.5 text-bc-electric" aria-hidden="true" />
                    </Button>
                  ) : null}
                  <Button
                    className={cn("h-8 min-h-8 shrink-0 px-2 text-[11px]", mobileLiveMode && "lg:h-8 lg:min-h-8 lg:px-3 lg:text-xs")}
                    disabled={pending || roomLockedForUser}
                    type="submit"
                    variant="primary"
                  >
                    <Send className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Send
                  </Button>
                </div>
              </div>
            </form>

            {currentUserCanModerate ? (
              <input
                accept=".jpg,.jpeg,.jfif,.png,.gif,.webp,.avif,.bmp,.zip,image/jpeg,image/png,image/gif,image/webp,image/avif,image/bmp,application/zip"
                className="sr-only"
                disabled={attachmentUploading || roomLockedForUser}
                onChange={handleAttachmentChange}
                ref={attachmentInputRef}
                tabIndex={-1}
                type="file"
              />
            ) : null}

            {composerToolsOpen ? (
              <section className={cn("rounded-md border border-bc-line bg-bc-ink p-2", mobileLiveMode && "p-1.5")}>
                <div className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap">
                  {liveStarsEnabled ? (
                    <Button
                      className="min-h-8 px-2 text-xs"
                      disabled={roomLockedForUser}
                      onClick={() => {
                        setStarsPanelOpen((open) => !open);
                        setGifPanelOpen(false);
                        setAssetPanelOpen(false);
                        setComposerToolsOpen(false);
                      }}
                      type="button"
                      variant={starsPanelOpen ? "dark" : "ghost"}
                    >
                      <Star className="h-3.5 w-3.5" aria-hidden="true" />
                      Stars
                    </Button>
                  ) : null}
                  <Button
                    className="min-h-8 px-2 text-xs"
                    disabled={roomLockedForUser}
                    onClick={() => {
                      setGifPanelOpen((open) => !open);
                      setAssetPanelOpen(false);
                      setStarsPanelOpen(false);
                      setComposerToolsOpen(false);
                    }}
                    type="button"
                    variant={gifPanelOpen ? "dark" : "ghost"}
                  >
                    <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
                    GIF
                  </Button>
                  {currentUserCanModerate ? (
                    <Button
                      className="min-h-8 px-2 text-xs"
                      disabled={pending || attachmentUploading || roomLockedForUser}
                      onClick={() => {
                        attachmentInputRef.current?.click();
                        closeComposerPanels();
                      }}
                      title="Attach a temporary image or ZIP file"
                      type="button"
                      variant="ghost"
                    >
                      {attachmentUploading ? (
                        <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      Attach
                    </Button>
                  ) : null}
                  <Button
                    className="min-h-8 px-2 text-xs"
                    disabled={roomLockedForUser}
                    onClick={() => {
                      setAssetPanelOpen((open) => !open);
                      setGifPanelOpen(false);
                      setStarsPanelOpen(false);
                      setComposerToolsOpen(false);
                    }}
                    type="button"
                    variant={assetPanelOpen ? "dark" : "ghost"}
                  >
                    <Smile className="h-3.5 w-3.5" aria-hidden="true" />
                    Stickers
                  </Button>
                  {currentUserCanClearChat ? (
                    <form action={formAction}>
                      <input name="intent" type="hidden" value="clear-room" />
                      <input name="roomId" type="hidden" value={selectedRoom.id} />
                      <Button className="w-full min-h-8 px-2 text-xs" disabled={pending} size="sm" type="submit" variant="pink">
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Clear
                      </Button>
                    </form>
                  ) : null}
                </div>
              </section>
            ) : null}

            {starsPanelOpen ? renderStarsForm(undefined, true) : null}

            {assetPanelOpen ? (
              <section className="rounded-md border border-bc-line bg-bc-ink p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge tone="pink">Custom chat assets</Badge>
                  <span className="text-xs font-semibold text-bc-muted">{assets.length} available</span>
                </div>

                {assets.length ? (
                  <div className="mt-3 grid gap-4">
                    {[
                      { label: "Stickers", items: stickerAssets },
                      { label: "Animated emoji", items: emojiAssets }
                    ].map((group) =>
                      group.items.length ? (
                        <div key={group.label}>
                          <p className="text-xs font-semibold uppercase text-bc-muted">{group.label}</p>
                          <div
                            className={`mt-2 grid gap-2 ${
                              compact ? "grid-cols-[repeat(auto-fit,minmax(88px,1fr))]" : "grid-cols-3 sm:grid-cols-4 md:grid-cols-6"
                            }`}
                          >
                            {group.items.map((asset) => (
                              <form action={formAction} className="min-w-0" key={asset.id}>
                                <input name="intent" type="hidden" value="asset" />
                                <input name="roomId" type="hidden" value={selectedRoom.id} />
                                <input name="assetId" type="hidden" value={asset.id} />
                                <button
                                  className="bc-focus-ring group grid w-full gap-2 rounded-md border border-bc-line bg-bc-panel p-2 text-left transition hover:border-bc-electric/60"
                                  disabled={pending || roomLockedForUser}
                                  title={`${asset.name} ${asset.shortcode}`}
                                  type="submit"
                                >
                                  <span className="relative aspect-square w-full overflow-hidden rounded-md bg-bc-void">
                                    <Image
                                      alt={asset.name}
                                      className="h-full w-full object-contain transition group-hover:scale-105"
                                      height={160}
                                      sizes={compact ? "96px" : "140px"}
                                      src={asset.imageUrl}
                                      unoptimized
                                      width={160}
                                    />
                                  </span>
                                  <span className="truncate text-xs font-semibold text-white">{asset.name}</span>
                                  <span className="flex flex-wrap gap-1">
                                    <Badge className="py-0.5" tone={asset.kind === "emoji" ? "cyan" : "pink"}>
                                      {asset.kind}
                                    </Badge>
                                    {asset.isAnimated ? (
                                      <Badge className="py-0.5" tone="acid">
                                        Animated
                                      </Badge>
                                    ) : null}
                                  </span>
                                </button>
                              </form>
                            ))}
                          </div>
                        </div>
                      ) : null
                    )}
                  </div>
                ) : (
                  <p className="mt-3 rounded-md border border-dashed border-bc-line bg-bc-panel p-3 text-sm text-bc-muted">
                    No custom stickers or emoji are available yet.
                  </p>
                )}
              </section>
            ) : null}

            {gifPanelOpen ? (
              <section className="rounded-md border border-bc-line bg-bc-ink p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge tone="cyan">GIFs</Badge>
                  <span className="text-xs font-semibold text-bc-muted">Unified search</span>
                </div>
                <form className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]" onSubmit={searchGifs}>
                  <input
                    className="min-h-10 min-w-0 rounded-md border border-bc-line bg-bc-panel px-3 py-2 text-sm text-white"
                    maxLength={80}
                    onChange={(event) => setGifQuery(event.target.value)}
                    placeholder="Search GIFs"
                    type="search"
                    value={gifQuery}
                  />
                  <Button disabled={gifLoading} type="submit" variant="ghost">
                    <Search className="h-4 w-4" aria-hidden="true" />
                    Search
                  </Button>
                </form>

                {gifLoading && !gifResults.length ? <p className="mt-3 text-sm text-bc-muted">Loading GIFs...</p> : null}
                {gifError ? (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-bc-line bg-bc-panel px-3 py-2">
                    <p className="text-sm text-bc-muted">{gifError}</p>
                    <Button disabled={gifLoading} onClick={() => void loadGifs(gifQuery)} size="sm" type="button" variant="ghost">
                      Retry
                    </Button>
                  </div>
                ) : null}

                {gifResults.length ? (
                  <div
                    className="mt-3 max-h-[22rem] overflow-y-auto pr-1"
                    onScroll={handleGifResultsScroll}
                    ref={gifResultsViewportRef}
                  >
                    <div
                      className={`grid gap-2 ${
                        compact ? "grid-cols-[repeat(auto-fit,minmax(120px,1fr))]" : "grid-cols-2 sm:grid-cols-3 md:grid-cols-4"
                      }`}
                    >
                      {gifResults.map((gif, index) => {
                        const resultSize = imageSize(gif.width, gif.height);

                        return (
                          <form action={formAction} key={`${gif.id}-${index}`}>
                            <input name="intent" type="hidden" value="gif" />
                            <input name="roomId" type="hidden" value={selectedRoom.id} />
                            <input name="gifId" type="hidden" value={gif.id} />
                            <input name="gifProvider" type="hidden" value={gif.provider} />
                            <input name="gifUrl" type="hidden" value={gif.gifUrl} />
                            <input name="gifPreviewUrl" type="hidden" value={gif.previewUrl} />
                            <input name="gifAlt" type="hidden" value={gif.title} />
                            <input name="gifWidth" type="hidden" value={gif.width ?? ""} />
                            <input name="gifHeight" type="hidden" value={gif.height ?? ""} />
                            <input name="gifQuery" type="hidden" value={gifQuery.trim()} />
                            <button
                              className="bc-focus-ring group relative aspect-square w-full overflow-hidden rounded-md border border-bc-line bg-bc-panel"
                              disabled={pending || roomLockedForUser}
                              title={gif.title}
                              type="submit"
                            >
                              <Image
                                alt={gif.title}
                                className="h-full w-full object-cover transition group-hover:scale-105"
                                data-chat-media-motion={performancePreferences.animatedMediaEnabled ? "animated" : "preview"}
                                height={resultSize.height}
                                sizes={compact ? "160px" : "220px"}
                                src={gif.previewUrl}
                                unoptimized
                                width={resultSize.width}
                              />
                            </button>
                          </form>
                        );
                      })}
                    </div>
                    {gifLoading ? <p className="py-3 text-center text-xs font-semibold text-bc-muted">Loading more GIFs...</p> : null}
                    {!gifLoading && gifNextOffset === null ? (
                      <p className="py-3 text-center text-xs font-semibold text-bc-muted">End of results.</p>
                    ) : null}
                  </div>
                ) : null}
              </section>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-bc-line bg-bc-ink p-3">
            <p className="text-sm text-bc-muted">
              {selectedRoom ? "Sign in to join the chat." : "Admin room setup is needed before chat opens."}
            </p>
            {selectedRoom ? (
              <ButtonLink href="/auth/login" size="sm" variant="ghost">
                <LogIn className="h-4 w-4" aria-hidden="true" />
                Login
              </ButtonLink>
            ) : null}
          </div>
        )}
      </div>
      </div>
      {throwPickerOpen && currentUser && currentUserCanThrowSheep ? (
        <MobileThrowPicker currentUserId={currentUser.id} onClose={closeThrowPicker} users={visiblePresence} />
      ) : null}
    </section>
  );
}
