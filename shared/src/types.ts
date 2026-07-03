/** Domain model shared between server and web. */

export type CardColor = "cyan" | "violet" | "amber" | "rose" | "emerald" | "slate";
export type CardPriority = "low" | "medium" | "high" | "urgent";

/* ── Auth & membership ── */

export type BoardRole = "owner" | "editor" | "viewer";
/** What someone with just the URL (no membership) can do. */
export type LinkAccess = "none" | "viewer" | "editor";

const ROLE_ORDER: Record<BoardRole, number> = { viewer: 0, editor: 1, owner: 2 };
export function roleAtLeast(role: BoardRole, min: BoardRole): boolean {
  return ROLE_ORDER[role] >= ROLE_ORDER[min];
}

/** Org-wide role. The first account of an org becomes its superadmin. */
export type OrgRole = "superadmin" | "member";

/** Presence-style availability the user picks themselves. */
export type UserStatus = "active" | "away" | "busy" | "dnd";

export interface Account {
  id: string;
  name: string;
  email: string;
  role: OrgRole;
  status: UserStatus;
  /** Free-text status line, e.g. "On vacation until Monday". */
  statusText: string;
  /** Job title shown on the profile, e.g. "Frontend Engineer". */
  title: string;
  /** Uploaded profile picture (server-relative /uploads/… url), null = initials. */
  avatarUrl: string | null;
}

/* ── Organizations ──
 * An organization is simply the email domain: everyone @gmail.com is one org,
 * everyone @acme.io another. Org membership gates the people directory,
 * direct messages, group chats, and direct (email) board invites. */

export function orgOf(email: string): string {
  return email.slice(email.lastIndexOf("@") + 1).toLowerCase();
}

export interface OrgPerson {
  id: string;
  name: string;
  email: string;
  role?: OrgRole;
  status?: UserStatus;
  statusText?: string;
  title?: string;
  avatarUrl?: string | null;
}

/** Live profile change broadcast to the whole org (rename, avatar, status…). */
export interface OrgProfilePayload {
  userId: string;
  name: string;
  title: string;
  status: UserStatus;
  statusText: string;
  avatarUrl: string | null;
}

/* ── Scheduled meetings/events (org-scoped) ── */

export interface OrgEvent {
  id: string;
  title: string;
  org: string;
  createdBy: string;
  createdByName: string;
  /** userIds invited, always including the creator */
  participantIds: string[];
  participantNames: Record<string, string>;
  /** conversation for the event's chat thread; null = no thread */
  conversationId: string | null;
  /** meeting room code — join at /meet/<code>; null for legacy events */
  meetingCode?: string | null;
  /** epoch ms */
  startTs: number;
  durationMin: number;
  createdAt: number;
}

/** A standalone video meeting room (Google Meet-style), org-scoped. */
export interface Meeting {
  /** join code, e.g. "fkp-qhxa-dzt" — also the room id */
  code: string;
  title: string;
  org: string;
  createdBy: string;
  createdByName: string;
  createdAt: number;
}

/* ── Notifications ── */

export type NotificationType =
  | "board.invite"
  | "chat.group"
  | "chat.message"
  | "chat.mention"
  | "chat.reply"
  | "chat.reaction"
  | "call.started"
  | "event.invite"
  | "reminder"
  | "event.reminder"
  | "task.due";

/** A personal reminder — fires an in-app notification at `remindAt`. */
export interface Reminder {
  id: string;
  userId: string;
  title: string;
  note: string;
  /** epoch ms when the notification should fire */
  remindAt: number;
  /** set once the notification has been delivered */
  firedAt: number | null;
  createdAt: number;
}

export interface AppNotification {
  id: string;
  type: NotificationType;
  /** headline, e.g. `Olivia invited you to "Roadmap"` */
  title: string;
  /** secondary line, e.g. `as editor` */
  body: string;
  /** in-app destination, e.g. `/board/b123` or `/messages?c=cv1` */
  link: string;
  read: boolean;
  ts: number;
}

/* ── Direct & group messaging (org-scoped) ── */

/**
 * dm      — private 1:1
 * group   — private, invite-only group
 * channel — public to the whole org; anyone can browse and join
 */
export type ConversationKind = "dm" | "group" | "channel";

export interface Conversation {
  id: string;
  kind: ConversationKind;
  /** group/channel title; empty for DMs (clients show the other member's name) */
  name: string;
  /** channel topic/description — shown in the header */
  topic: string;
  /** email domain shared by every member */
  org: string;
  memberIds: string[];
  memberNames: Record<string, string>;
  createdBy: string;
  createdAt: number;
  lastTs: number;
  lastPreview: string;
}

/** A file or image shared in a conversation (uploaded via /api/upload). */
export interface Attachment {
  url: string;
  name: string;
  size: number;
  mime: string;
}

export interface DirectMessage {
  id: string;
  convId: string;
  authorId: string;
  authorName: string;
  text: string;
  attachment: Attachment | null;
  /** emoji -> ids of users who reacted with it */
  reactions: Record<string, string[]>;
  /** id of the message this replies to — thread replies live outside the main stream */
  parentId: string | null;
  /** number of thread replies (maintained on parent messages) */
  replyCount: number;
  /** set when the author edits the message */
  editedAt: number | null;
  /** tombstone: text cleared, attachment removed */
  deleted: boolean;
  ts: number;
}

/* ── Calls (WebRTC signaling; media flows peer-to-peer) ── */

export interface CallPeerInfo {
  /** socket id — the signaling address of the peer */
  id: string;
  userId: string;
  name: string;
}

export type CallSignalData =
  | { kind: "offer"; sdp: string }
  | { kind: "answer"; sdp: string }
  | { kind: "ice"; candidate?: unknown }
  /** AV status so peers can render avatars / mute badges / share highlight */
  | { kind: "state"; micOn: boolean; camOn: boolean; screenOn: boolean; handUp?: boolean };

export interface BoardMember {
  name: string;
  role: BoardRole;
  addedAt: number;
}

/* ── Board contents ── */

export interface Comment {
  id: string;
  author: string;
  authorColor: string;
  text: string;
  createdAt: number;
}

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export type BoardTemplate = "kanban" | "sprint" | "retro" | "blank";

export interface Card {
  id: string;
  title: string;
  description: string;
  color: CardColor;
  labels: string[];
  priority: CardPriority;
  /** epoch ms, or null when unset */
  dueDate: number | null;
  createdAt: number;
  updatedAt: number;
  createdBy: string;
  comments: Comment[];
  checklist: ChecklistItem[];
  /** Account ids of board members this task is assigned to. */
  assignees: string[];
  /** When true, only assignees and the board owner may edit/move/delete this card. */
  locked: boolean;
  /** epoch ms when a due-soon notification was sent for this card (dedupe). */
  dueNotifiedAt?: number | null;
}

export interface Column {
  id: string;
  title: string;
  cardIds: string[];
  /** Soft work-in-progress limit; null = no limit. Exceeding it warns, never blocks. */
  wipLimit: number | null;
}

export type ActivityType =
  | "board.created"
  | "board.renamed"
  | "card.created"
  | "card.updated"
  | "card.moved"
  | "card.deleted"
  | "card.commented"
  | "card.assigned"
  | "card.unassigned"
  | "card.locked"
  | "card.unlocked"
  | "column.created"
  | "column.renamed"
  | "column.moved"
  | "column.deleted"
  | "member.joined"
  | "member.role"
  | "member.removed"
  | "board.undo"
  | "board.redo";

export interface ActivityEntry {
  id: string;
  type: ActivityType;
  actor: string;
  actorColor: string;
  message: string;
  ts: number;
}

export interface Board {
  id: string;
  name: string;
  version: number;
  createdAt: number;
  /** Account id of the creator; "system" for the public demo board. */
  ownerId: string;
  linkAccess: LinkAccess;
  members: Record<string, BoardMember>;
  columns: Column[];
  cards: Record<string, Card>;
  activity: ActivityEntry[];
}

/* ── Realtime ── */

export interface User {
  /** assigned by the server (socket id) */
  id: string;
  name: string;
  color: string;
  /** account id when authenticated, null for guests */
  userId: string | null;
  role: BoardRole;
}

export interface ChatMessage {
  id: string;
  userId: string | null;
  author: string;
  authorColor: string;
  text: string;
  ts: number;
}

export interface CursorPosition {
  id: string;
  /** normalized 0..1 relative to the board area */
  x: number;
  y: number;
}

export interface ServerError {
  code: string;
  message: string;
}

/** Socket.io event maps — gives full type-safety on both ends. */
export interface ServerToClientEvents {
  "board:state": (board: Board) => void;
  "board:meta": (meta: { canUndo: boolean; canRedo: boolean; role: BoardRole }) => void;
  "presence:update": (users: User[]) => void;
  "cursor:move": (pos: CursorPosition) => void;
  "cursor:leave": (payload: { id: string }) => void;
  "activity:new": (entry: ActivityEntry) => void;
  "chat:history": (messages: ChatMessage[]) => void;
  "chat:new": (message: ChatMessage) => void;
  "chat:typing": (payload: { id: string; name: string }) => void;
  "card:focus": (payload: { id: string; cardId: string | null }) => void;
  "server:error": (err: ServerError) => void;
  /** Personal events, delivered to every socket of an authenticated user. */
  "notify:new": (notification: AppNotification) => void;
  "dm:new": (message: DirectMessage) => void;
  "dm:react": (payload: { convId: string; messageId: string; reactions: Record<string, string[]> }) => void;
  /** Edited or deleted message — replace it in place. */
  "dm:update": (message: DirectMessage) => void;
  "dm:typing": (payload: { convId: string; userId: string; name: string }) => void;
  "conv:new": (conversation: Conversation) => void;
  /** Someone in the org came online / went offline, or entered/left a meeting. */
  "org:presence": (payload: { userId: string; online: boolean; busy?: boolean }) => void;
  "org:profile": (payload: OrgProfilePayload) => void;
  /* Call lifecycle & signaling */
  "call:peers": (payload: { convId: string; peers: CallPeerInfo[] }) => void;
  "call:peer-joined": (payload: { convId: string; peer: CallPeerInfo }) => void;
  "call:peer-left": (payload: { convId: string; id: string }) => void;
  "call:signal": (payload: { convId: string; from: string; data: CallSignalData }) => void;
  /** Live participant count, sent to all conversation members. */
  "call:count": (payload: { convId: string; count: number }) => void;
}

export interface ClientToServerEvents {
  "board:join": (payload: { boardId: string; user: { name: string; color: string } }) => void;
  "board:rename": (payload: { name: string }) => void;
  "board:undo": () => void;
  "board:redo": () => void;
  "cursor:move": (payload: { x: number; y: number }) => void;
  "card:create": (payload: { columnId: string; title: string }) => void;
  "card:update": (payload: { cardId: string; patch: Partial<CardPatch> }) => void;
  "card:move": (payload: { cardId: string; from: string; to: string; index: number }) => void;
  "card:delete": (payload: { cardId: string }) => void;
  "card:comment": (payload: { cardId: string; text: string }) => void;
  "card:assign": (payload: { cardId: string; userId: string }) => void;
  "card:unassign": (payload: { cardId: string; userId: string }) => void;
  "card:set-lock": (payload: { cardId: string; locked: boolean }) => void;
  "column:create": (payload: { title: string }) => void;
  "column:rename": (payload: { columnId: string; title: string }) => void;
  "column:move": (payload: { columnId: string; index: number }) => void;
  "column:delete": (payload: { columnId: string }) => void;
  "checklist:add": (payload: { cardId: string; text: string }) => void;
  "checklist:toggle": (payload: { cardId: string; itemId: string }) => void;
  "checklist:remove": (payload: { cardId: string; itemId: string }) => void;
  "column:set-wip": (payload: { columnId: string; limit: number | null }) => void;
  "card:focus": (payload: { cardId: string | null }) => void;
  "chat:send": (payload: { text: string }) => void;
  "chat:typing": () => void;
  "dm:send": (payload: {
    convId: string;
    text: string;
    attachment?: Attachment | null;
    parentId?: string | null;
  }) => void;
  "dm:react": (payload: { convId: string; messageId: string; emoji: string }) => void;
  "dm:edit": (payload: { convId: string; messageId: string; text: string }) => void;
  "dm:delete": (payload: { convId: string; messageId: string }) => void;
  "dm:typing": (payload: { convId: string }) => void;
  "call:join": (payload: { convId: string }) => void;
  "call:leave": (payload: { convId: string }) => void;
  "call:signal": (payload: { convId: string; to: string; data: CallSignalData }) => void;
  "member:set-role": (payload: { userId: string; role: "editor" | "viewer" }) => void;
  "member:remove": (payload: { userId: string }) => void;
  "board:set-link-access": (payload: { access: LinkAccess }) => void;
}

export interface CardPatch {
  title: string;
  description: string;
  color: CardColor;
  labels: string[];
  priority: CardPriority;
  dueDate: number | null;
}
