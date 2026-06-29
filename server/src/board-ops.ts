import type {
  ActivityEntry,
  ActivityType,
  Board,
  BoardRole,
  BoardTemplate,
  Card,
  CardColor,
  CardPatch,
  ChecklistItem,
  Comment,
  LinkAccess,
  User,
} from "@liveboard/shared";
import { newId } from "./ids.js";

const MAX_ACTIVITY = 60;
const MAX_CARDS_PER_BOARD = 500;
const MAX_COLUMNS_PER_BOARD = 12;
const MAX_COMMENTS_PER_CARD = 100;
const MAX_ASSIGNEES_PER_CARD = 6;

const CARD_COLORS: CardColor[] = ["cyan", "violet", "amber", "rose", "emerald"];

export class OpError extends Error {
  constructor(
    public code: string,
    message: string
  ) {
    super(message);
  }
}

export interface BoardOwner {
  id: string;
  name: string;
}

const TEMPLATE_COLUMNS: Record<BoardTemplate, string[]> = {
  kanban: ["To do", "In progress", "Done"],
  sprint: ["Backlog", "Sprint", "In progress", "Review", "Done"],
  retro: ["Went well", "To improve", "Action items"],
  blank: ["Tasks"],
};

function makeCard(title: string, color: CardColor, createdBy = "LiveBoard"): Card {
  const now = Date.now();
  return {
    id: newId("c"),
    title,
    description: "",
    color,
    labels: [],
    priority: "medium",
    dueDate: null,
    createdAt: now,
    updatedAt: now,
    createdBy,
    comments: [],
    checklist: [],
    assignees: [],
    locked: false,
  };
}

export function defaultBoard(
  id: string,
  name: string,
  owner?: BoardOwner,
  linkAccess: LinkAccess = "none",
  template: BoardTemplate = "kanban"
): Board {
  const now = Date.now();
  const columns = TEMPLATE_COLUMNS[template].map((title) => ({
    id: newId("col"),
    title,
    cardIds: [] as string[],
    wipLimit: null,
  }));
  const cards: Record<string, Card> = {};
  // Seed the kanban template so first-time users see the realtime sync immediately.
  if (template === "kanban") {
    const c1 = makeCard("Drag me to another column", "cyan");
    const c2 = makeCard("Open this board in two tabs", "violet");
    const c3 = makeCard("Click a card to edit details, labels & comments", "amber");
    cards[c1.id] = c1;
    cards[c2.id] = c2;
    cards[c3.id] = c3;
    columns[0]!.cardIds.push(c1.id, c2.id);
    columns[1]!.cardIds.push(c3.id);
  }
  return {
    id,
    name,
    version: 0,
    createdAt: now,
    ownerId: owner?.id ?? "system",
    linkAccess,
    members: owner
      ? { [owner.id]: { name: owner.name, role: "owner" as const, addedAt: now } }
      : {},
    columns,
    cards,
    activity: [],
  };
}

/** Fills fields added after a board was persisted — keeps old stored boards valid. */
export function normalizeBoard(board: Board): Board {
  board.ownerId ??= "system";
  board.linkAccess ??= "editor";
  board.members ??= {};
  board.activity ??= [];
  for (const col of board.columns) col.wipLimit ??= null;
  for (const card of Object.values(board.cards)) {
    card.checklist ??= [];
    card.comments ??= [];
    card.labels ??= [];
    card.assignees ??= [];
    card.locked ??= false;
  }
  return board;
}

function pushActivity(
  board: Board,
  type: ActivityType,
  actor: Pick<User, "name" | "color">,
  message: string
): ActivityEntry {
  const entry: ActivityEntry = {
    id: newId("a"),
    type,
    actor: actor.name,
    actorColor: actor.color,
    message,
    ts: Date.now(),
  };
  board.activity.unshift(entry);
  if (board.activity.length > MAX_ACTIVITY) board.activity.length = MAX_ACTIVITY;
  return entry;
}

function bump(board: Board) {
  board.version += 1;
}

/**
 * Who is performing the mutation. `userId`/`role` are present for live socket
 * actors and enable per-card restrictions; tests and system actors may omit them.
 */
type Actor = Pick<User, "name" | "color"> & Partial<Pick<User, "userId" | "role">>;

/** True when the actor may modify a given card despite a lock. */
export function canTouchCard(card: Card, actor: Actor): boolean {
  if (!card.locked) return true;
  if (actor.role === "owner") return true;
  return actor.userId != null && card.assignees.includes(actor.userId);
}

function assertCardEditable(card: Card, actor: Actor) {
  if (!canTouchCard(card, actor))
    throw new OpError(
      "locked",
      `"${card.title}" is locked — only its assignees or the owner can change it`
    );
}

export function renameBoard(board: Board, actor: Actor, name: string): ActivityEntry {
  const old = board.name;
  board.name = name;
  bump(board);
  return pushActivity(board, "board.renamed", actor, `renamed board "${old}" to "${name}"`);
}

export function createCard(
  board: Board,
  actor: Actor,
  columnId: string,
  title: string
): ActivityEntry {
  if (Object.keys(board.cards).length >= MAX_CARDS_PER_BOARD)
    throw new OpError("limit", `Board is full (max ${MAX_CARDS_PER_BOARD} cards)`);
  const col = board.columns.find((c) => c.id === columnId);
  if (!col) throw new OpError("not_found", "Column not found");
  const card = makeCard(
    title,
    CARD_COLORS[Math.floor(Math.random() * CARD_COLORS.length)]!,
    actor.name
  );
  board.cards[card.id] = card;
  col.cardIds.push(card.id);
  bump(board);
  return pushActivity(board, "card.created", actor, `added "${title}" to ${col.title}`);
}

export function updateCard(
  board: Board,
  actor: Actor,
  cardId: string,
  patch: Partial<CardPatch>
): ActivityEntry {
  const card = board.cards[cardId];
  if (!card) throw new OpError("not_found", "Card not found");
  assertCardEditable(card, actor);
  if (patch.title !== undefined) card.title = patch.title;
  if (patch.description !== undefined) card.description = patch.description;
  if (patch.color !== undefined) card.color = patch.color;
  if (patch.labels !== undefined) card.labels = patch.labels;
  if (patch.priority !== undefined) card.priority = patch.priority;
  if (patch.dueDate !== undefined) card.dueDate = patch.dueDate;
  card.updatedAt = Date.now();
  bump(board);
  return pushActivity(board, "card.updated", actor, `updated "${card.title}"`);
}

export function moveCard(
  board: Board,
  actor: Actor,
  cardId: string,
  from: string,
  to: string,
  index: number
): ActivityEntry {
  const src = board.columns.find((c) => c.id === from);
  const dst = board.columns.find((c) => c.id === to);
  const card = board.cards[cardId];
  if (!src || !dst || !card) throw new OpError("not_found", "Card or column not found");
  assertCardEditable(card, actor);
  if (!src.cardIds.includes(cardId)) throw new OpError("stale", "Card is no longer in that column");
  src.cardIds = src.cardIds.filter((c) => c !== cardId);
  dst.cardIds.splice(Math.min(index, dst.cardIds.length), 0, cardId);
  bump(board);
  return pushActivity(board, "card.moved", actor, `moved "${card.title}" to ${dst.title}`);
}

export function deleteCard(board: Board, actor: Actor, cardId: string): ActivityEntry {
  const card = board.cards[cardId];
  if (!card) throw new OpError("not_found", "Card not found");
  assertCardEditable(card, actor);
  delete board.cards[cardId];
  for (const col of board.columns) col.cardIds = col.cardIds.filter((c) => c !== cardId);
  bump(board);
  return pushActivity(board, "card.deleted", actor, `deleted "${card.title}"`);
}

export function commentOnCard(
  board: Board,
  actor: Actor,
  cardId: string,
  text: string
): ActivityEntry {
  const card = board.cards[cardId];
  if (!card) throw new OpError("not_found", "Card not found");
  if (card.comments.length >= MAX_COMMENTS_PER_CARD)
    throw new OpError("limit", "Too many comments on this card");
  const comment: Comment = {
    id: newId("m"),
    author: actor.name,
    authorColor: actor.color,
    text,
    createdAt: Date.now(),
  };
  card.comments.push(comment);
  card.updatedAt = comment.createdAt;
  bump(board);
  return pushActivity(board, "card.commented", actor, `commented on "${card.title}"`);
}

export function createColumn(board: Board, actor: Actor, title: string): ActivityEntry {
  if (board.columns.length >= MAX_COLUMNS_PER_BOARD)
    throw new OpError("limit", `Max ${MAX_COLUMNS_PER_BOARD} columns per board`);
  board.columns.push({ id: newId("col"), title, cardIds: [], wipLimit: null });
  bump(board);
  return pushActivity(board, "column.created", actor, `added column "${title}"`);
}

export function setWipLimit(
  board: Board,
  actor: Actor,
  columnId: string,
  limit: number | null
): ActivityEntry {
  const col = board.columns.find((c) => c.id === columnId);
  if (!col) throw new OpError("not_found", "Column not found");
  col.wipLimit = limit;
  bump(board);
  return pushActivity(
    board,
    "column.renamed",
    actor,
    limit === null ? `removed the WIP limit on ${col.title}` : `set a WIP limit of ${limit} on ${col.title}`
  );
}

/* ── Assignment & locking ──
 * Rules, enforced server-side:
 *  - only registered board members can be assigned (guests never)
 *  - the owner may assign/unassign anyone; editors may only claim/release themselves
 *  - a locked card can only be edited/moved/deleted by its assignees or the owner
 *  - locking/unlocking requires being the owner or an assignee of that card
 */

export function assignCard(
  board: Board,
  actor: Actor,
  cardId: string,
  userId: string
): ActivityEntry {
  const card = board.cards[cardId];
  if (!card) throw new OpError("not_found", "Card not found");
  const member = board.members[userId];
  if (!member) throw new OpError("not_found", "That person is not a member of this board");
  if (actor.role !== "owner" && actor.userId !== userId)
    throw new OpError("forbidden", "Only the owner can assign tasks to other people");
  if (card.assignees.includes(userId))
    throw new OpError("conflict", `${member.name} is already assigned`);
  if (card.assignees.length >= MAX_ASSIGNEES_PER_CARD)
    throw new OpError("limit", `Max ${MAX_ASSIGNEES_PER_CARD} assignees per card`);
  card.assignees.push(userId);
  card.updatedAt = Date.now();
  bump(board);
  const self = actor.userId === userId;
  return pushActivity(
    board,
    "card.assigned",
    actor,
    self ? `claimed "${card.title}"` : `assigned ${member.name} to "${card.title}"`
  );
}

export function unassignCard(
  board: Board,
  actor: Actor,
  cardId: string,
  userId: string
): ActivityEntry {
  const card = board.cards[cardId];
  if (!card) throw new OpError("not_found", "Card not found");
  if (actor.role !== "owner" && actor.userId !== userId)
    throw new OpError("forbidden", "Only the owner can unassign other people");
  if (!card.assignees.includes(userId))
    throw new OpError("not_found", "That person is not assigned to this card");
  card.assignees = card.assignees.filter((id) => id !== userId);
  card.updatedAt = Date.now();
  bump(board);
  const name = board.members[userId]?.name ?? "a former member";
  const self = actor.userId === userId;
  return pushActivity(
    board,
    "card.unassigned",
    actor,
    self ? `released "${card.title}"` : `unassigned ${name} from "${card.title}"`
  );
}

export function setCardLock(
  board: Board,
  actor: Actor,
  cardId: string,
  locked: boolean
): ActivityEntry {
  const card = board.cards[cardId];
  if (!card) throw new OpError("not_found", "Card not found");
  const isOwner = actor.role === "owner";
  const isAssignee = actor.userId != null && card.assignees.includes(actor.userId);
  if (!isOwner && !isAssignee)
    throw new OpError("forbidden", "Only the owner or an assignee can lock or unlock a card");
  if (locked && card.assignees.length === 0)
    throw new OpError("invalid", "Assign someone before locking the card");
  if (card.locked === locked)
    throw new OpError("conflict", locked ? "Card is already locked" : "Card is not locked");
  card.locked = locked;
  card.updatedAt = Date.now();
  bump(board);
  return pushActivity(
    board,
    locked ? "card.locked" : "card.unlocked",
    actor,
    locked
      ? `locked "${card.title}" to its assignees`
      : `unlocked "${card.title}" for all editors`
  );
}

/* ── Checklists ── */

export function addChecklistItem(
  board: Board,
  actor: Actor,
  cardId: string,
  text: string
): ActivityEntry {
  const card = board.cards[cardId];
  if (!card) throw new OpError("not_found", "Card not found");
  assertCardEditable(card, actor);
  if (card.checklist.length >= 30) throw new OpError("limit", "Checklist is full (max 30 items)");
  const item: ChecklistItem = { id: newId("k"), text, done: false };
  card.checklist.push(item);
  card.updatedAt = Date.now();
  bump(board);
  return pushActivity(board, "card.updated", actor, `added a checklist item to "${card.title}"`);
}

export function toggleChecklistItem(
  board: Board,
  actor: Actor,
  cardId: string,
  itemId: string
): ActivityEntry {
  const card = board.cards[cardId];
  if (!card) throw new OpError("not_found", "Card not found");
  assertCardEditable(card, actor);
  const item = card.checklist.find((i) => i.id === itemId);
  if (!item) throw new OpError("not_found", "Checklist item not found");
  item.done = !item.done;
  card.updatedAt = Date.now();
  bump(board);
  return pushActivity(
    board,
    "card.updated",
    actor,
    `${item.done ? "completed" : "reopened"} "${item.text}" on "${card.title}"`
  );
}

export function removeChecklistItem(
  board: Board,
  actor: Actor,
  cardId: string,
  itemId: string
): ActivityEntry {
  const card = board.cards[cardId];
  if (!card) throw new OpError("not_found", "Card not found");
  assertCardEditable(card, actor);
  const before = card.checklist.length;
  card.checklist = card.checklist.filter((i) => i.id !== itemId);
  if (card.checklist.length === before)
    throw new OpError("not_found", "Checklist item not found");
  card.updatedAt = Date.now();
  bump(board);
  return pushActivity(board, "card.updated", actor, `removed a checklist item from "${card.title}"`);
}

export function renameColumn(
  board: Board,
  actor: Actor,
  columnId: string,
  title: string
): ActivityEntry {
  const col = board.columns.find((c) => c.id === columnId);
  if (!col) throw new OpError("not_found", "Column not found");
  const old = col.title;
  col.title = title;
  bump(board);
  return pushActivity(board, "column.renamed", actor, `renamed column "${old}" to "${title}"`);
}

export function moveColumn(
  board: Board,
  actor: Actor,
  columnId: string,
  index: number
): ActivityEntry {
  const pos = board.columns.findIndex((c) => c.id === columnId);
  if (pos === -1) throw new OpError("not_found", "Column not found");
  const [col] = board.columns.splice(pos, 1);
  board.columns.splice(Math.min(index, board.columns.length), 0, col!);
  bump(board);
  return pushActivity(board, "column.moved", actor, `reordered column "${col!.title}"`);
}

/* ── Membership (never part of undo history) ── */

export function addMember(
  board: Board,
  userId: string,
  name: string,
  role: Exclude<BoardRole, "owner">
): ActivityEntry {
  const existing = board.members[userId];
  // Joining again never downgrades an existing membership.
  if (!existing || (existing.role === "viewer" && role === "editor")) {
    board.members[userId] = { name, role, addedAt: existing?.addedAt ?? Date.now() };
  }
  bump(board);
  return pushActivity(
    board,
    "member.joined",
    { name, color: "#7d8fa3" },
    `joined the board as ${board.members[userId]!.role}`
  );
}

export function setMemberRole(
  board: Board,
  actor: Actor,
  userId: string,
  role: Exclude<BoardRole, "owner">
): ActivityEntry {
  const member = board.members[userId];
  if (!member) throw new OpError("not_found", "Member not found");
  if (userId === board.ownerId) throw new OpError("forbidden", "The owner's role cannot change");
  member.role = role;
  bump(board);
  return pushActivity(board, "member.role", actor, `made ${member.name} ${role === "editor" ? "an editor" : "a viewer"}`);
}

export function removeMember(board: Board, actor: Actor, userId: string): ActivityEntry {
  const member = board.members[userId];
  if (!member) throw new OpError("not_found", "Member not found");
  if (userId === board.ownerId) throw new OpError("forbidden", "The owner cannot be removed");
  delete board.members[userId];
  // A removed member must not linger on task assignments; unlock cards left
  // with nobody assigned so they don't become permanently uneditable.
  for (const card of Object.values(board.cards)) {
    if (!card.assignees.includes(userId)) continue;
    card.assignees = card.assignees.filter((id) => id !== userId);
    if (card.assignees.length === 0) card.locked = false;
  }
  bump(board);
  return pushActivity(board, "member.removed", actor, `removed ${member.name} from the board`);
}

export function setLinkAccess(board: Board, actor: Actor, access: LinkAccess): ActivityEntry {
  board.linkAccess = access;
  bump(board);
  const label =
    access === "none" ? "members only" : `anyone with the link can ${access === "editor" ? "edit" : "view"}`;
  return pushActivity(board, "board.renamed", actor, `set link access: ${label}`);
}

export function deleteColumn(board: Board, actor: Actor, columnId: string): ActivityEntry {
  const pos = board.columns.findIndex((c) => c.id === columnId);
  if (pos === -1) throw new OpError("not_found", "Column not found");
  if (board.columns.length <= 1) throw new OpError("limit", "A board needs at least one column");
  const [col] = board.columns.splice(pos, 1);
  for (const cardId of col!.cardIds) delete board.cards[cardId];
  bump(board);
  return pushActivity(
    board,
    "column.deleted",
    actor,
    `deleted column "${col!.title}" (${col!.cardIds.length} cards)`
  );
}
