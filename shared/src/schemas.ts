import { z } from "zod";

/** Zod schemas that validate every client-originated socket payload. */

export const LIMITS = {
  boardId: 64,
  boardName: 80,
  cardTitle: 140,
  cardDescription: 2000,
  columnTitle: 60,
  commentText: 500,
  userName: 40,
  labels: 8,
  labelLength: 24,
} as const;

export const cardColorSchema = z.enum(["cyan", "violet", "amber", "rose", "emerald", "slate"]);
export const cardPrioritySchema = z.enum(["low", "medium", "high", "urgent"]);

export const boardJoinSchema = z.object({
  boardId: z
    .string()
    .min(1)
    .max(LIMITS.boardId)
    .regex(/^[a-zA-Z0-9_-]+$/, "board id may only contain letters, digits, - and _"),
  user: z.object({
    name: z.string().min(1).max(LIMITS.userName),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  }),
});

export const boardRenameSchema = z.object({
  name: z.string().trim().min(1).max(LIMITS.boardName),
});

export const cursorMoveSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
});

export const cardCreateSchema = z.object({
  columnId: z.string().min(1).max(64),
  title: z.string().trim().min(1).max(LIMITS.cardTitle),
});

export const cardPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(LIMITS.cardTitle),
    description: z.string().max(LIMITS.cardDescription),
    color: cardColorSchema,
    labels: z.array(z.string().trim().min(1).max(LIMITS.labelLength)).max(LIMITS.labels),
    priority: cardPrioritySchema,
    dueDate: z.number().int().positive().nullable(),
  })
  .partial();

export const cardUpdateSchema = z.object({
  cardId: z.string().min(1).max(64),
  patch: cardPatchSchema,
});

export const cardMoveSchema = z.object({
  cardId: z.string().min(1).max(64),
  from: z.string().min(1).max(64),
  to: z.string().min(1).max(64),
  index: z.number().int().min(0).max(10_000),
});

export const cardDeleteSchema = z.object({
  cardId: z.string().min(1).max(64),
});

export const cardCommentSchema = z.object({
  cardId: z.string().min(1).max(64),
  text: z.string().trim().min(1).max(LIMITS.commentText),
});

export const columnCreateSchema = z.object({
  title: z.string().trim().min(1).max(LIMITS.columnTitle),
});

export const columnRenameSchema = z.object({
  columnId: z.string().min(1).max(64),
  title: z.string().trim().min(1).max(LIMITS.columnTitle),
});

export const columnMoveSchema = z.object({
  columnId: z.string().min(1).max(64),
  index: z.number().int().min(0).max(100),
});

export const columnDeleteSchema = z.object({
  columnId: z.string().min(1).max(64),
});

export const boardCreateRequestSchema = z.object({
  name: z.string().trim().min(1).max(LIMITS.boardName).optional(),
  template: z.enum(["kanban", "sprint", "retro", "blank"]).optional(),
});

/* ── Checklists & WIP ── */

export const checklistAddSchema = z.object({
  cardId: z.string().min(1).max(64),
  text: z.string().trim().min(1).max(140),
});

export const checklistToggleSchema = z.object({
  cardId: z.string().min(1).max(64),
  itemId: z.string().min(1).max(64),
});

export const checklistRemoveSchema = checklistToggleSchema;

export const columnSetWipSchema = z.object({
  columnId: z.string().min(1).max(64),
  limit: z.number().int().min(1).max(50).nullable(),
});

export const cardFocusSchema = z.object({
  cardId: z.string().min(1).max(64).nullable(),
});

/* ── Assignment & card locking ── */

export const cardAssignSchema = z.object({
  cardId: z.string().min(1).max(64),
  userId: z.string().min(1).max(64),
});

export const cardUnassignSchema = cardAssignSchema;

export const cardLockSchema = z.object({
  cardId: z.string().min(1).max(64),
  locked: z.boolean(),
});

/* ── Auth ── */

export const registerSchema = z.object({
  name: z.string().trim().min(1).max(LIMITS.userName),
  email: z.string().trim().toLowerCase().email().max(120),
  password: z.string().min(8).max(100),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(120),
  password: z.string().min(1).max(100),
});

/* ── Profile & user management ── */

export const profileUpdateSchema = z.object({
  name: z.string().trim().min(1).max(LIMITS.userName).optional(),
  title: z.string().trim().max(80).optional(),
  status: z.enum(["active", "away", "busy", "dnd"]).optional(),
  statusText: z.string().trim().max(120).optional(),
  /** Server-relative upload url, or null to remove the picture. */
  avatarUrl: z.string().max(300).nullable().optional(),
});

export const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1).max(100),
  newPassword: z.string().min(8).max(100),
});

/** Superadmin edits to another account. */
export const adminUserUpdateSchema = z.object({
  role: z.enum(["superadmin", "member"]).optional(),
  disabled: z.boolean().optional(),
  name: z.string().trim().min(1).max(LIMITS.userName).optional(),
});

/* ── Sharing & chat ── */

export const inviteCreateSchema = z.object({
  role: z.enum(["editor", "viewer"]),
  /** When provided, adds this account directly instead of creating a link. */
  email: z.string().trim().toLowerCase().email().max(120).optional(),
});

export const chatSendSchema = z.object({
  text: z.string().trim().min(1).max(LIMITS.commentText),
});

export const memberSetRoleSchema = z.object({
  userId: z.string().min(1).max(64),
  role: z.enum(["editor", "viewer"]),
});

export const memberRemoveSchema = z.object({
  userId: z.string().min(1).max(64),
});

export const linkAccessSchema = z.object({
  access: z.enum(["none", "viewer", "editor"]),
});

/* ── Org messaging & notifications ── */

export const conversationCreateSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("dm"),
    userId: z.string().min(1).max(64),
  }),
  z.object({
    kind: z.literal("group"),
    name: z.string().trim().min(1).max(60),
    memberIds: z.array(z.string().min(1).max(64)).min(1).max(20),
  }),
  z.object({
    kind: z.literal("channel"),
    /** Slack-style channel names: lowercase, digits, dashes. */
    name: z
      .string()
      .trim()
      .toLowerCase()
      .min(1)
      .max(40)
      .regex(/^[a-z0-9][a-z0-9-_]*$/, "channel names use lowercase letters, digits and dashes"),
    topic: z.string().trim().max(140).optional().default(""),
  }),
]);

export const attachmentSchema = z.object({
  /** Only server-issued upload paths are accepted — never external URLs. */
  url: z.string().regex(/^\/uploads\/[a-zA-Z0-9_.-]+$/),
  name: z.string().min(1).max(120),
  size: z.number().int().min(0).max(8 * 1024 * 1024),
  mime: z.string().min(1).max(80),
});

export const dmSendSchema = z.object({
  convId: z.string().min(1).max(64),
  /** Text may be empty when the message is only an attachment. */
  text: z.string().trim().max(LIMITS.commentText),
  attachment: attachmentSchema.nullish(),
  /** When set, this message is a thread reply to the given parent. */
  parentId: z.string().min(1).max(64).nullish(),
});

export const dmEditSchema = z.object({
  convId: z.string().min(1).max(64),
  messageId: z.string().min(1).max(64),
  text: z.string().trim().min(1).max(LIMITS.commentText),
});

export const dmDeleteSchema = z.object({
  convId: z.string().min(1).max(64),
  messageId: z.string().min(1).max(64),
});

export const dmTypingSchema = z.object({
  convId: z.string().min(1).max(64),
});

export const dmReactSchema = z.object({
  convId: z.string().min(1).max(64),
  messageId: z.string().min(1).max(64),
  /** A single emoji grapheme (allow a little slack for ZWJ sequences). */
  emoji: z.string().min(1).max(16),
});

/* ── Scheduled meetings/events ── */

export const reminderCreateSchema = z.object({
  title: z.string().trim().min(1).max(120),
  note: z.string().trim().max(280).optional().default(""),
  remindAt: z.number().int().positive(),
});

export const eventCreateSchema = z.object({
  title: z.string().trim().min(1).max(120),
  startTs: z.number().int().positive(),
  durationMin: z.number().int().min(5).max(8 * 60),
  participantIds: z.array(z.string().min(1).max(64)).max(20).default([]),
  conversationId: z.string().min(1).max(64).nullish(),
});

/* ── Call signaling ── */

export const callJoinSchema = z.object({
  convId: z.string().min(1).max(64),
});

export const meetingCreateSchema = z.object({
  title: z.string().trim().max(80).optional().default(""),
  /** teammates to notify with a join link */
  inviteIds: z.array(z.string().min(1).max(64)).max(20).optional().default([]),
});

export const callSignalSchema = z.object({
  convId: z.string().min(1).max(64),
  to: z.string().min(1).max(64),
  data: z.union([
    z.object({ kind: z.literal("offer"), sdp: z.string().max(100_000) }),
    z.object({ kind: z.literal("answer"), sdp: z.string().max(100_000) }),
    z.object({ kind: z.literal("ice"), candidate: z.unknown() }),
    z.object({
      kind: z.literal("state"),
      micOn: z.boolean(),
      camOn: z.boolean(),
      screenOn: z.boolean(),
      handUp: z.boolean().optional(),
    }),
  ]),
});
