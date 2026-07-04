import express from "express";
import { createServer } from "node:http";
import { mkdirSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Server, type Socket } from "socket.io";
import cors from "cors";
import type { ZodSchema } from "zod";
import {
  boardCreateRequestSchema,
  boardJoinSchema,
  boardRenameSchema,
  cardAssignSchema,
  cardCommentSchema,
  cardCreateSchema,
  cardDeleteSchema,
  cardFocusSchema,
  cardLockSchema,
  cardMoveSchema,
  cardUnassignSchema,
  cardUpdateSchema,
  chatSendSchema,
  checklistAddSchema,
  checklistRemoveSchema,
  checklistToggleSchema,
  columnCreateSchema,
  columnDeleteSchema,
  columnMoveSchema,
  columnRenameSchema,
  callJoinSchema,
  callSignalSchema,
  columnSetWipSchema,
  conversationCreateSchema,
  cursorMoveSchema,
  dmDeleteSchema,
  dmEditSchema,
  dmReactSchema,
  dmSendSchema,
  dmTypingSchema,
  eventCreateSchema,
  inviteCreateSchema,
  linkAccessSchema,
  loginSchema,
  adminUserUpdateSchema,
  meetingCreateSchema,
  memberRemoveSchema,
  memberSetRoleSchema,
  orgOf,
  passwordChangeSchema,
  profileUpdateSchema,
  registerSchema,
  reminderCreateSchema,
  roleAtLeast,
  type Account,
  type AppNotification,
  type Board,
  type BoardRole,
  type CallPeerInfo,
  type ChatMessage,
  type ClientToServerEvents,
  type Conversation,
  type DirectMessage,
  type Meeting,
  type NotificationType,
  type OrgEvent,
  type Reminder,
  type ServerToClientEvents,
  type User,
} from "@liveboard/shared";
import { config } from "./config.js";
import { logger } from "./logger.js";
import { createStore, type UserRecord } from "./store.js";
import { BoardHistory } from "./history.js";
import { TokenBucket } from "./rate-limit.js";
import { metrics } from "./metrics.js";
import { newId } from "./ids.js";
import {
  hashPassword,
  readBearer,
  requireAuth,
  signToken,
  verifyPassword,
  verifyToken,
  type AuthedRequest,
  type TokenPayload,
} from "./auth.js";
import * as ops from "./board-ops.js";

const app = express();
// Behind Render/other PaaS proxies req.ip must come from X-Forwarded-For,
// otherwise every client shares the proxy's IP and rate limits collide.
app.set("trust proxy", 1);
app.use(cors({ origin: config.corsOrigins }));

// Shared files & images live on disk next to the server process.
const UPLOAD_DIR = join(process.cwd(), "uploads");
mkdirSync(UPLOAD_DIR, { recursive: true });
app.use(
  "/uploads",
  express.static(UPLOAD_DIR, { immutable: true, maxAge: "365d", index: false })
);

app.use(express.json({ limit: "64kb" }));
app.use(
  (err: Error, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err instanceof SyntaxError) return res.status(400).json({ error: "Malformed JSON body" });
    next(err);
  }
);

const httpServer = createServer(app);
const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: { origin: config.corsOrigins },
});

// Optional Redis adapter: enables horizontal scaling across instances
if (config.REDIS_URL) {
  const { createAdapter } = await import("@socket.io/redis-adapter");
  const { default: Redis } = await import("ioredis");
  const pub = new Redis(config.REDIS_URL);
  const sub = pub.duplicate();
  io.adapter(createAdapter(pub, sub));
  logger.info("socket: Redis adapter enabled (multi-instance ready)");
}

const store = await createStore(config.DATABASE_URL);
const history = new BoardHistory();
const presence = new Map<string, Map<string, User>>(); // boardId -> socketId -> user
const calls = new Map<string, Map<string, CallPeerInfo>>(); // convId -> socketId -> peer
// Org-wide presence (Slack-style green dots): userId -> open socket count.
const onlineCounts = new Map<string, number>();
const userOrgCache = new Map<string, string>(); // userId -> org domain

export function isOnline(userId: string): boolean {
  return (onlineCounts.get(userId) ?? 0) > 0;
}

// "In a meeting" presence: userId -> number of active call joins.
const busyCounts = new Map<string, number>();

export function isBusy(userId: string): boolean {
  return (busyCounts.get(userId) ?? 0) > 0;
}

function trackBusy(userId: string, delta: 1 | -1): void {
  const next = Math.max(0, (busyCounts.get(userId) ?? 0) + delta);
  if (next === 0) busyCounts.delete(userId);
  else busyCounts.set(userId, next);
  const flipped = (delta === 1 && next === 1) || (delta === -1 && next === 0);
  if (!flipped) return;
  const org = userOrgCache.get(userId);
  if (org)
    io.to(`org:${org}`).emit("org:presence", { userId, online: isOnline(userId), busy: next > 0 });
}

// Standalone meeting rooms (Google Meet-style): join by code at /meet/<code>.
// Ephemeral by design — codes expire when the server restarts, like demo Meet links.
const meetings = new Map<string, Meeting>();
const MEETING_CODE_ALPHABET = "abcdefghijkmnpqrstuvwxyz";

function newMeetingCode(): string {
  const part = (n: number) =>
    Array.from(
      { length: n },
      () => MEETING_CODE_ALPHABET[Math.floor(Math.random() * MEETING_CODE_ALPHABET.length)]
    ).join("");
  let code: string;
  do {
    code = `${part(3)}-${part(4)}-${part(3)}`;
  } while (meetings.has(code));
  return code;
}

function createMeeting(title: string, creator: { id: string; name: string }, org: string): Meeting {
  const meeting: Meeting = {
    code: newMeetingCode(),
    title: title || "Meeting",
    org,
    createdBy: creator.id,
    createdByName: creator.name,
    createdAt: Date.now(),
  };
  meetings.set(meeting.code, meeting);
  if (meetings.size > 500) {
    const oldest = meetings.keys().next().value;
    if (oldest) meetings.delete(oldest);
  }
  return meeting;
}

const MEETING_CODE_RE = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;

/**
 * Meeting rooms are in-memory, but their links live on in chat messages and
 * scheduled events. A well-formed code that isn't registered (e.g. after a
 * server restart) revives the room instead of 404ing, like Jitsi room URLs.
 */
function reviveMeeting(code: string, requester: { id: string; name: string }, org: string): Meeting | null {
  const existing = meetings.get(code);
  if (existing) return existing;
  if (!MEETING_CODE_RE.test(code)) return null;
  const meeting: Meeting = {
    code,
    title: "Meeting",
    org,
    createdBy: requester.id,
    createdByName: requester.name,
    createdAt: Date.now(),
  };
  meetings.set(code, meeting);
  return meeting;
}

// Rate limits: mutations are cheap but not free; cursors are high-frequency by design.
const mutationLimiter = new TokenBucket(20, 10);
const cursorLimiter = new TokenBucket(90, 45);
const authLimiter = new TokenBucket(10, 0.2); // login/register attempts per IP

// Debounced persistence: coalesce rapid drag events into one write per board
const saveTimers = new Map<string, NodeJS.Timeout>();
function scheduleSave(boardId: string, board: Board) {
  clearTimeout(saveTimers.get(boardId));
  saveTimers.set(
    boardId,
    setTimeout(() => {
      saveTimers.delete(boardId);
      void store.saveBoard(boardId, board);
    }, 400)
  );
}

const chatTimers = new Map<string, NodeJS.Timeout>();
function scheduleChatSave(boardId: string, messages: ChatMessage[]) {
  clearTimeout(chatTimers.get(boardId));
  chatTimers.set(
    boardId,
    setTimeout(() => {
      chatTimers.delete(boardId);
      void store.saveChat(boardId, messages);
    }, 400)
  );
}

/** Load a board and upgrade its shape if it predates newer fields. */
async function loadBoard(boardId: string): Promise<Board | null> {
  const board = await store.getBoard(boardId);
  return board ? ops.normalizeBoard(board) : null;
}

const MAX_NOTIFICATIONS = 50;
const MAX_DM_MESSAGES = 300;

/** Persist a notification for a user and push it live to all their sockets. */
async function notify(
  userId: string,
  type: NotificationType,
  title: string,
  body: string,
  link: string
): Promise<void> {
  const item: AppNotification = {
    id: newId("n"),
    type,
    title,
    body,
    link,
    read: false,
    ts: Date.now(),
  };
  const items = await store.getNotifications(userId);
  items.unshift(item);
  if (items.length > MAX_NOTIFICATIONS) items.length = MAX_NOTIFICATIONS;
  await store.saveNotifications(userId, items);
  io.to(`user:${userId}`).emit("notify:new", item);
}

/** The public demo board is auto-created and editable by anyone with the link. */
async function getDemoBoard(): Promise<Board> {
  const existing = await loadBoard("demo");
  if (existing) return existing;
  const board = ops.defaultBoard("demo", "Demo board", undefined, "editor");
  await store.saveBoard("demo", board);
  metrics.boardsCreatedTotal += 1;
  return board;
}

function resolveRole(board: Board, account: TokenPayload | null): BoardRole | null {
  if (account) {
    const member = board.members[account.sub];
    if (member) return member.role;
  }
  return board.linkAccess === "none" ? null : board.linkAccess;
}

/* ─── REST: health & observability ─────────────────────── */

app.get("/health", (_req, res) => res.json({ ok: true, uptime: process.uptime() }));
app.get("/metrics", (_req, res) => res.json(metrics.snapshot(presence.size)));

/* ─── REST: auth ───────────────────────────────────────── */

function toAccount(user: UserRecord): Account {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    statusText: user.statusText,
    title: user.title,
    avatarUrl: user.avatarUrl,
  };
}

/**
 * Every org gets exactly one superadmin to start with: the earliest-created
 * account. Runs lazily so orgs seeded before roles existed get one too.
 */
async function ensureOrgSuperadmin(org: string): Promise<void> {
  const users = await store.listUsersByOrg(org);
  if (users.length === 0 || users.some((u) => u.role === "superadmin")) return;
  const oldest = users.reduce((a, b) => (b.createdAt < a.createdAt ? b : a));
  oldest.role = "superadmin";
  await store.updateUser(oldest);
  logger.info("superadmin bootstrapped", { org, userId: oldest.id });
}

app.post("/api/auth/register", async (req, res) => {
  if (!authLimiter.take(req.ip ?? "unknown")) {
    metrics.rateLimitedTotal += 1;
    return res.status(429).json({ error: "Too many attempts, try again later" });
  }
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid input" });
  const { name, email, password } = parsed.data;
  if (await store.getUserByEmail(email))
    return res.status(409).json({ error: "An account with this email already exists" });
  // First account of an org becomes its superadmin.
  const orgPeers = await store.listUsersByOrg(orgOf(email));
  const user: UserRecord = {
    id: newId("u", 12),
    email,
    name,
    passHash: hashPassword(password),
    createdAt: Date.now(),
    role: orgPeers.length === 0 ? "superadmin" : "member",
    status: "active",
    statusText: "",
    title: "",
    avatarUrl: null,
    disabled: false,
  };
  await store.createUser(user);
  logger.info("account created", { userId: user.id, role: user.role });
  res.status(201).json({
    token: signToken({ sub: user.id, name: user.name }),
    account: toAccount(user),
  });
});

app.post("/api/auth/login", async (req, res) => {
  if (!authLimiter.take(req.ip ?? "unknown")) {
    metrics.rateLimitedTotal += 1;
    return res.status(429).json({ error: "Too many attempts, try again later" });
  }
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid input" });
  const user = await store.getUserByEmail(parsed.data.email);
  if (!user || !verifyPassword(parsed.data.password, user.passHash))
    return res.status(401).json({ error: "Wrong email or password" });
  if (user.disabled)
    return res.status(403).json({ error: "This account has been deactivated. Contact your admin." });
  await ensureOrgSuperadmin(orgOf(user.email));
  const fresh = (await store.getUserById(user.id)) ?? user;
  res.json({
    token: signToken({ sub: fresh.id, name: fresh.name }),
    account: toAccount(fresh),
  });
});

app.get("/api/auth/me", requireAuth, async (req: AuthedRequest, res) => {
  const user = await store.getUserById(req.auth!.sub);
  if (!user) return res.status(401).json({ error: "Account no longer exists" });
  if (user.disabled)
    return res.status(403).json({ error: "This account has been deactivated. Contact your admin." });
  await ensureOrgSuperadmin(orgOf(user.email));
  const fresh = (await store.getUserById(user.id)) ?? user;
  res.json({ account: toAccount(fresh) });
});

/* ─── REST: my profile (settings page) ─────────────────── */

app.patch("/api/me", requireAuth, async (req: AuthedRequest, res) => {
  const user = await store.getUserById(req.auth!.sub);
  if (!user) return res.status(401).json({ error: "Account no longer exists" });
  const parsed = profileUpdateSchema.safeParse(req.body ?? {});
  if (!parsed.success)
    return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid input" });
  const p = parsed.data;
  if (p.avatarUrl !== undefined && p.avatarUrl !== null && !p.avatarUrl.startsWith("/uploads/"))
    return res.status(400).json({ error: "Avatar must be an uploaded file" });
  const renamed = p.name !== undefined && p.name !== user.name;
  if (p.name !== undefined) user.name = p.name;
  if (p.title !== undefined) user.title = p.title;
  if (p.status !== undefined) user.status = p.status;
  if (p.statusText !== undefined) user.statusText = p.statusText;
  if (p.avatarUrl !== undefined) user.avatarUrl = p.avatarUrl;
  await store.updateUser(user);
  logger.info("profile updated", { userId: user.id, renamed });

  // Conversations and boards snapshot member names — sync them on rename so
  // DM titles and board avatars don't go stale.
  if (renamed) {
    for (const conv of await store.listConversationsForUser(user.id)) {
      conv.memberNames[user.id] = user.name;
      await store.saveConversation(conv);
    }
    for (const summary of await store.listBoardsForUser(user.id)) {
      const board = await loadBoard(summary.id);
      if (!board?.members[user.id]) continue;
      board.members[user.id]!.name = user.name;
      await store.saveBoard(board.id, board);
      io.to(board.id).emit("board:state", board);
    }
  }

  // Let everyone in the org refresh this person in their directory live.
  io.to(`org:${orgOf(user.email)}`).emit("org:profile", {
    userId: user.id,
    name: user.name,
    title: user.title,
    status: user.status,
    statusText: user.statusText,
    avatarUrl: user.avatarUrl,
  });

  // Token embeds the display name — reissue so the UI stays consistent after a rename.
  res.json({ account: toAccount(user), token: signToken({ sub: user.id, name: user.name }) });
});

app.post("/api/me/password", requireAuth, async (req: AuthedRequest, res) => {
  const user = await store.getUserById(req.auth!.sub);
  if (!user) return res.status(401).json({ error: "Account no longer exists" });
  const parsed = passwordChangeSchema.safeParse(req.body ?? {});
  if (!parsed.success)
    return res.status(400).json({ error: "New password must be at least 8 characters" });
  if (!verifyPassword(parsed.data.currentPassword, user.passHash))
    return res.status(403).json({ error: "Current password is incorrect" });
  user.passHash = hashPassword(parsed.data.newPassword);
  await store.updateUser(user);
  logger.info("password changed", { userId: user.id });
  res.json({ ok: true });
});

/* ─── REST: user management (superadmin only) ──────────── */

async function requireSuperadmin(
  req: AuthedRequest,
  res: express.Response
): Promise<UserRecord | null> {
  const me = await store.getUserById(req.auth!.sub);
  if (!me) {
    res.status(401).json({ error: "Account no longer exists" });
    return null;
  }
  await ensureOrgSuperadmin(orgOf(me.email));
  const fresh = (await store.getUserById(me.id)) ?? me;
  if (fresh.role !== "superadmin") {
    res.status(403).json({ error: "Superadmin access required" });
    return null;
  }
  return fresh;
}

app.get("/api/admin/users", requireAuth, async (req: AuthedRequest, res) => {
  const me = await requireSuperadmin(req, res);
  if (!me) return;
  const users = await store.listUsersByOrg(orgOf(me.email));
  res.json({
    org: orgOf(me.email),
    users: users
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((u) => ({
        ...toAccount(u),
        disabled: u.disabled,
        createdAt: u.createdAt,
        online: isOnline(u.id),
      })),
  });
});

app.patch("/api/admin/users/:id", requireAuth, async (req: AuthedRequest, res) => {
  const me = await requireSuperadmin(req, res);
  if (!me) return;
  const target = await store.getUserById(String(req.params.id).slice(0, 64));
  if (!target || orgOf(target.email) !== orgOf(me.email))
    return res.status(404).json({ error: "No such user in your organization" });
  const parsed = adminUserUpdateSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Invalid request body" });
  const p = parsed.data;
  if (target.id === me.id && (p.role === "member" || p.disabled === true))
    return res.status(400).json({ error: "You cannot demote or deactivate yourself" });
  if (p.role !== undefined) target.role = p.role;
  if (p.disabled !== undefined) target.disabled = p.disabled;
  if (p.name !== undefined) target.name = p.name;
  await store.updateUser(target);
  logger.info("admin user update", { by: me.id, target: target.id, patch: p });
  res.json({
    user: { ...toAccount(target), disabled: target.disabled, createdAt: target.createdAt, online: isOnline(target.id) },
  });
});

/* ─── REST: boards ─────────────────────────────────────── */

app.get("/api/boards", requireAuth, async (req: AuthedRequest, res) => {
  res.json({ boards: await store.listBoardsForUser(req.auth!.sub) });
});

app.post("/api/boards", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = boardCreateRequestSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Invalid request body" });
  const id = newId("b", 12);
  const board = ops.defaultBoard(
    id,
    parsed.data.name ?? "Untitled board",
    { id: req.auth!.sub, name: req.auth!.name },
    "none",
    parsed.data.template ?? "kanban"
  );
  await store.saveBoard(id, board);
  metrics.boardsCreatedTotal += 1;
  logger.info("board created", { boardId: id, owner: req.auth!.sub });
  res.status(201).json({ id, name: board.name });
});

app.get("/api/boards/:id/export", async (req, res) => {
  const board = await loadBoard(String(req.params.id).slice(0, 64));
  if (!board) return res.status(404).json({ error: "Board not found" });
  const role = resolveRole(board, readBearer(req));
  if (!role) return res.status(403).json({ error: "No access to this board" });
  res.setHeader("Content-Disposition", `attachment; filename="liveboard-${board.id}.json"`);
  res.json(board);
});

/* ─── REST: invites ────────────────────────────────────── */

app.post("/api/boards/:id/invites", requireAuth, async (req: AuthedRequest, res) => {
  const board = await loadBoard(String(req.params.id).slice(0, 64));
  if (!board) return res.status(404).json({ error: "Board not found" });
  if (board.members[req.auth!.sub]?.role !== "owner")
    return res.status(403).json({ error: "Only the owner can invite" });
  const parsed = inviteCreateSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Invalid request body" });

  // Direct invite: add an existing account as a member immediately.
  // Restricted to the inviter's organization (same email domain); use a link
  // invite to bring in people from outside the org.
  if (parsed.data.email) {
    const inviter = await store.getUserById(req.auth!.sub);
    if (!inviter) return res.status(401).json({ error: "Account no longer exists" });
    if (orgOf(parsed.data.email) !== orgOf(inviter.email))
      return res.status(403).json({
        error: `Direct invites are limited to your organization (@${orgOf(inviter.email)}). Share an invite link instead.`,
      });
    const target = await store.getUserByEmail(parsed.data.email);
    if (!target) return res.status(404).json({ error: "No account with that email" });
    if (board.members[target.id]) return res.status(409).json({ error: "Already a member" });
    ops.addMember(board, target.id, target.name, parsed.data.role);
    await store.saveBoard(board.id, board);
    io.to(board.id).emit("board:state", board);
    void notify(
      target.id,
      "board.invite",
      `${inviter.name} invited you to "${board.name}"`,
      `You joined as ${parsed.data.role}`,
      `/board/${board.id}`
    );
    return res.status(201).json({ added: true, name: target.name });
  }

  // Link invite: multi-use token, role baked in.
  const invite = {
    token: newId("i", 20),
    boardId: board.id,
    role: parsed.data.role,
    createdBy: req.auth!.sub,
    createdAt: Date.now(),
  };
  await store.createInvite(invite);
  res.status(201).json({ token: invite.token, role: invite.role });
});

app.get("/api/invites/:token", async (req, res) => {
  const invite = await store.getInvite(String(req.params.token).slice(0, 64));
  if (!invite) return res.status(404).json({ error: "Invite not found or expired" });
  const board = await loadBoard(invite.boardId);
  if (!board) return res.status(404).json({ error: "Board no longer exists" });
  res.json({ boardName: board.name, role: invite.role });
});

app.post("/api/invites/:token/accept", requireAuth, async (req: AuthedRequest, res) => {
  const invite = await store.getInvite(String(req.params.token).slice(0, 64));
  if (!invite) return res.status(404).json({ error: "Invite not found or expired" });
  const board = await loadBoard(invite.boardId);
  if (!board) return res.status(404).json({ error: "Board no longer exists" });
  ops.addMember(board, req.auth!.sub, req.auth!.name, invite.role);
  await store.saveBoard(board.id, board);
  io.to(board.id).emit("board:state", board);
  res.json({ boardId: board.id });
});

/* ─── REST: file & image sharing ───────────────────────── */

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

app.post(
  "/api/upload",
  requireAuth,
  // Clients always send application/octet-stream; the real mime travels in a header.
  express.raw({ type: () => true, limit: MAX_UPLOAD_BYTES }),
  async (req: AuthedRequest, res) => {
    const body = req.body as Buffer;
    if (!Buffer.isBuffer(body) || body.length === 0)
      return res.status(400).json({ error: "Empty upload" });
    const rawName = String(req.query.name ?? "file").slice(0, 120);
    // Keep the extension, drop anything path-like or exotic.
    const safeName = rawName.replace(/[^a-zA-Z0-9_.() -]/g, "_");
    const ext = (safeName.match(/\.[a-zA-Z0-9]{1,8}$/)?.[0] ?? "").toLowerCase();
    const mime = String(req.headers["x-file-mime"] ?? "application/octet-stream").slice(0, 80);
    const id = newId("f", 16);
    const fileName = `${id}${ext}`;
    try {
      await writeFile(join(UPLOAD_DIR, fileName), body);
    } catch (err) {
      logger.error("upload write failed", { err: String(err) });
      return res.status(500).json({ error: "Could not store the file" });
    }
    metrics.mutationsTotal += 1;
    res.status(201).json({
      attachment: { url: `/uploads/${fileName}`, name: safeName, size: body.length, mime },
    });
  }
);

/* ─── REST: organization directory ─────────────────────── */

app.get("/api/org/people", requireAuth, async (req: AuthedRequest, res) => {
  const me = await store.getUserById(req.auth!.sub);
  if (!me) return res.status(401).json({ error: "Account no longer exists" });
  const org = orgOf(me.email);
  const users = await store.listUsersByOrg(org);
  res.json({
    org,
    people: users
      .filter((u) => u.id !== me.id && !u.disabled)
      .map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        status: u.status,
        statusText: u.statusText,
        title: u.title,
        avatarUrl: u.avatarUrl,
        online: isOnline(u.id),
        busy: isBusy(u.id),
      })),
  });
});

/** Public profile of an org peer, with what you share: boards and their open tasks. */
app.get("/api/org/people/:id", requireAuth, async (req: AuthedRequest, res) => {
  const me = await store.getUserById(req.auth!.sub);
  if (!me) return res.status(401).json({ error: "Account no longer exists" });
  const target = await store.getUserById(String(req.params.id).slice(0, 64));
  if (!target || orgOf(target.email) !== orgOf(me.email))
    return res.status(404).json({ error: "No such person in your organization" });

  const sharedBoards: { id: string; name: string }[] = [];
  let assignedCards = 0;
  for (const summary of await store.listBoardsForUser(me.id)) {
    const board = await loadBoard(summary.id);
    if (!board || !board.members[target.id]) continue;
    sharedBoards.push({ id: board.id, name: board.name });
    for (const card of Object.values(board.cards)) {
      if ((card.assignees ?? []).includes(target.id)) assignedCards += 1;
    }
  }

  res.json({
    profile: {
      ...toAccount(target),
      disabled: target.disabled,
      createdAt: target.createdAt,
      online: isOnline(target.id),
      busy: isBusy(target.id),
      sharedBoards: sharedBoards.slice(0, 8),
      assignedCards,
    },
  });
});

/* ─── REST: standalone meetings (Google Meet-style rooms) ── */

app.post("/api/meetings", requireAuth, async (req: AuthedRequest, res) => {
  const me = await store.getUserById(req.auth!.sub);
  if (!me) return res.status(401).json({ error: "Account no longer exists" });
  const parsed = meetingCreateSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Invalid request body" });
  const org = orgOf(me.email);
  const meeting = createMeeting(parsed.data.title, { id: me.id, name: me.name }, org);

  // Invitees get a notification with the join link (same-org only).
  for (const id of new Set(parsed.data.inviteIds)) {
    if (id === me.id) continue;
    const u = await store.getUserById(id);
    if (!u || orgOf(u.email) !== org) continue;
    void notify(
      u.id,
      "call.started",
      `${me.name} invited you to "${meeting.title}"`,
      "Click to join the meeting",
      `/meet/${meeting.code}`
    );
  }
  res.status(201).json({ meeting });
});

app.get("/api/meetings/:code", requireAuth, async (req: AuthedRequest, res) => {
  const code = String(req.params.code ?? "").toLowerCase().trim();
  let meeting = meetings.get(code) ?? null;
  if (!meeting) {
    const me = await store.getUserById(req.auth!.sub);
    if (me) meeting = reviveMeeting(code, { id: me.id, name: me.name }, orgOf(me.email));
  }
  if (!meeting) return res.status(404).json({ error: "Meeting not found — check the code" });
  res.json({ meeting, participants: calls.get(meeting.code)?.size ?? 0 });
});

/* ─── REST: notifications ──────────────────────────────── */

/** Cards assigned to me across every board I belong to — powers the Today dashboard. */
app.get("/api/me/tasks", requireAuth, async (req: AuthedRequest, res) => {
  const userId = req.auth!.sub;
  const summaries = await store.listBoardsForUser(userId);
  const tasks: {
    boardId: string;
    boardName: string;
    cardId: string;
    title: string;
    columnTitle: string;
    priority: string;
    due: number | null;
    locked: boolean;
  }[] = [];
  for (const s of summaries) {
    const board = await loadBoard(s.id);
    if (!board) continue;
    for (const col of board.columns) {
      for (const cardId of col.cardIds) {
        const card = board.cards[cardId];
        if (!card || !card.assignees.includes(userId)) continue;
        tasks.push({
          boardId: board.id,
          boardName: board.name,
          cardId: card.id,
          title: card.title,
          columnTitle: col.title,
          priority: card.priority,
          due: card.dueDate ?? null,
          locked: card.locked,
        });
      }
    }
  }
  // Due-dated first (soonest at the top), then the rest by priority.
  const rank: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3, none: 4 };
  tasks.sort((a, b) => {
    if (a.due !== null && b.due !== null) return a.due - b.due;
    if (a.due !== null) return -1;
    if (b.due !== null) return 1;
    return (rank[a.priority] ?? 4) - (rank[b.priority] ?? 4);
  });
  res.json({ tasks });
});

app.get("/api/notifications", requireAuth, async (req: AuthedRequest, res) => {
  res.json({ notifications: await store.getNotifications(req.auth!.sub) });
});

app.post("/api/notifications/read", requireAuth, async (req: AuthedRequest, res) => {
  const items = await store.getNotifications(req.auth!.sub);
  for (const n of items) n.read = true;
  await store.saveNotifications(req.auth!.sub, items);
  res.json({ ok: true });
});

/* ─── REST: scheduled meetings/events ── */

app.post("/api/events", requireAuth, async (req: AuthedRequest, res) => {
  const me = await store.getUserById(req.auth!.sub);
  if (!me) return res.status(401).json({ error: "Account no longer exists" });
  const parsed = eventCreateSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Invalid request body" });
  const org = orgOf(me.email);

  const otherIds = [...new Set(parsed.data.participantIds)].filter((id) => id !== me.id);
  const others = await Promise.all(otherIds.map((id) => store.getUserById(id)));
  for (const u of others) {
    if (!u) return res.status(404).json({ error: "One of those accounts no longer exists" });
    if (orgOf(u.email) !== org)
      return res.status(403).json({ error: `${u.name} is outside your organization (@${org})` });
  }
  const conversationId = parsed.data.conversationId ?? null;
  if (conversationId) {
    const conv = await store.getConversation(conversationId);
    if (!conv || !conv.memberIds.includes(me.id))
      return res.status(403).json({ error: "You are not in that conversation" });
  }

  const participants = [me, ...(others as NonNullable<(typeof others)[number]>[])];

  // Every scheduled event gets a meeting room, joinable at /meet/<code>.
  // No group conversation is created — meetings live at /meet, not in chat.
  const meeting = createMeeting(parsed.data.title, { id: me.id, name: me.name }, org);

  const event: OrgEvent = {
    id: newId("ev", 12),
    title: parsed.data.title,
    org,
    createdBy: me.id,
    createdByName: me.name,
    participantIds: participants.map((p) => p.id),
    participantNames: Object.fromEntries(participants.map((p) => [p.id, p.name])),
    conversationId,
    meetingCode: meeting.code,
    startTs: parsed.data.startTs,
    durationMin: parsed.data.durationMin,
    createdAt: Date.now(),
  };
  await store.saveEvent(event);

  const when = new Date(event.startTs).toLocaleString(undefined, {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });
  for (const u of others) {
    void notify(
      u!.id,
      "event.invite",
      `${me.name} invited you: "${event.title}"`,
      `${when} · ${event.durationMin} min`,
      "/calendar"
    );
  }
  res.status(201).json({ event });
});

app.get("/api/events", requireAuth, async (req: AuthedRequest, res) => {
  const now = Date.now();
  const events = await store.listEventsForUser(
    req.auth!.sub,
    now - 7 * 86_400_000,
    now + 21 * 86_400_000
  );
  res.json({ events });
});

app.delete("/api/events/:id", requireAuth, async (req: AuthedRequest, res) => {
  const ev = await store.getEvent(req.params.id ?? "");
  if (!ev) return res.status(404).json({ error: "Event not found" });
  if (ev.createdBy !== req.auth!.sub)
    return res.status(403).json({ error: "Only the organizer can cancel a meeting" });
  await store.deleteEvent(ev.id);
  res.json({ ok: true });
});

/* ─── REST: personal reminders (calendar) ──────────────── */

app.post("/api/reminders", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = reminderCreateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid reminder payload" });
  if (parsed.data.remindAt < Date.now() - 60_000)
    return res.status(400).json({ error: "Pick a time in the future" });
  const reminder: Reminder = {
    id: newId("rm", 10),
    userId: req.auth!.sub,
    title: parsed.data.title,
    note: parsed.data.note,
    remindAt: parsed.data.remindAt,
    firedAt: null,
    createdAt: Date.now(),
  };
  await store.saveReminder(reminder);
  res.status(201).json({ reminder });
});

app.get("/api/reminders", requireAuth, async (req: AuthedRequest, res) => {
  const reminders = await store.listRemindersForUser(req.auth!.sub);
  res.json({ reminders });
});

app.delete("/api/reminders/:id", requireAuth, async (req: AuthedRequest, res) => {
  const mine = await store.listRemindersForUser(req.auth!.sub);
  const target = mine.find((r) => r.id === req.params.id);
  if (!target) return res.status(404).json({ error: "Reminder not found" });
  await store.deleteReminder(target.id);
  res.json({ ok: true });
});

/* ─── REST: create a card on a board (powers the chat /task command) ── */

app.post("/api/boards/:id/cards", requireAuth, async (req: AuthedRequest, res) => {
  const board = await loadBoard(req.params.id ?? "");
  if (!board) return res.status(404).json({ error: "Board not found" });
  const member = board.members[req.auth!.sub];
  if (!member || !roleAtLeast(member.role, "editor"))
    return res.status(403).json({ error: "You need editor access on that board" });

  const body = (req.body ?? {}) as {
    title?: unknown;
    columnId?: unknown;
    assignSelf?: unknown;
    dueDate?: unknown;
  };
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 140) : "";
  if (!title) return res.status(400).json({ error: "Task title is required" });
  const dueDate =
    typeof body.dueDate === "number" && Number.isFinite(body.dueDate) && body.dueDate > 0
      ? body.dueDate
      : null;
  const columnId =
    typeof body.columnId === "string" && board.columns.some((c) => c.id === body.columnId)
      ? body.columnId
      : board.columns[0]?.id;
  if (!columnId) return res.status(400).json({ error: "Board has no columns" });

  const actor = {
    name: member.name,
    color: "#a5b4fc",
    userId: req.auth!.sub,
    role: member.role,
  };
  const snapshot = structuredClone(board);
  let cardId: string;
  try {
    ops.createCard(board, actor, columnId, title);
    const col = board.columns.find((c) => c.id === columnId)!;
    cardId = col.cardIds[col.cardIds.length - 1]!;
    if (body.assignSelf === true) ops.assignCard(board, actor, cardId, req.auth!.sub);
    if (dueDate) {
      board.cards[cardId]!.dueDate = dueDate;
      board.cards[cardId]!.updatedAt = Date.now();
    }
  } catch (err) {
    if (err instanceof ops.OpError) return res.status(400).json({ error: err.message });
    throw err;
  }
  history.record(board.id, snapshot);
  scheduleSave(board.id, board);
  io.to(board.id).emit("board:state", board);
  const latest = board.activity[0];
  if (latest) io.to(board.id).emit("activity:new", latest);
  res.status(201).json({ cardId, boardId: board.id, boardName: board.name });
});

/* ─── REST: workspace overview (analytics across my boards) ── */

app.get("/api/me/overview", requireAuth, async (req: AuthedRequest, res) => {
  const userId = req.auth!.sub;
  const summaries = await store.listBoardsForUser(userId);
  const now = Date.now();
  const weekAgo = now - 7 * 86_400_000;

  const boards: { id: string; name: string; total: number; done: number; overdue: number }[] = [];
  const load = new Map<string, { userId: string; name: string; count: number; overdue: number }>();
  const activity: (Board["activity"][number] & { boardId: string; boardName: string })[] = [];
  let doneThisWeek = 0;
  let overdueTotal = 0;
  let unassigned = 0;

  for (const s of summaries) {
    const board = await loadBoard(s.id);
    if (!board) continue;
    const lastColId = board.columns[board.columns.length - 1]?.id;
    let bTotal = 0;
    let bDone = 0;
    let bOverdue = 0;
    for (const col of board.columns) {
      for (const cid of col.cardIds) {
        const card = board.cards[cid];
        if (!card) continue;
        bTotal += 1;
        const isDone = col.id === lastColId;
        if (isDone) {
          bDone += 1;
          if (card.updatedAt >= weekAgo) doneThisWeek += 1;
          continue;
        }
        const isOverdue = card.dueDate !== null && card.dueDate < now;
        if (isOverdue) {
          bOverdue += 1;
          overdueTotal += 1;
        }
        if (card.assignees.length === 0) unassigned += 1;
        for (const a of card.assignees) {
          const cur = load.get(a) ?? {
            userId: a,
            name: board.members[a]?.name ?? "Former member",
            count: 0,
            overdue: 0,
          };
          cur.count += 1;
          if (isOverdue) cur.overdue += 1;
          load.set(a, cur);
        }
      }
    }
    boards.push({ id: board.id, name: board.name, total: bTotal, done: bDone, overdue: bOverdue });
    for (const entry of board.activity.slice(0, 6))
      activity.push({ ...entry, boardId: board.id, boardName: board.name });
  }
  activity.sort((a, b) => b.ts - a.ts);

  res.json({
    kpis: { boards: summaries.length, doneThisWeek, overdue: overdueTotal, unassigned },
    boards,
    load: [...load.values()].sort((a, b) => b.count - a.count),
    activity: activity.slice(0, 12),
  });
});

/* ─── REST: org-scoped conversations (DMs & group chats) ── */

app.get("/api/conversations", requireAuth, async (req: AuthedRequest, res) => {
  const userId = req.auth!.sub;
  const conversations = await store.listConversationsForUser(userId);
  const reads = await store.getReads(userId);
  // Unread counts per conversation: messages after my read marker, from others.
  const unread: Record<string, number> = {};
  for (const conv of conversations) {
    conv.topic ??= "";
    const marker = reads[conv.id] ?? 0;
    if (conv.lastTs <= marker) continue;
    const messages = await store.getMessages(conv.id);
    let n = 0;
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i]!;
      if (m.ts <= marker) break;
      if (m.authorId !== userId && !m.parentId) n += 1;
    }
    if (n > 0) unread[conv.id] = n;
  }
  res.json({ conversations, unread });
});

app.post("/api/conversations", requireAuth, async (req: AuthedRequest, res) => {
  const me = await store.getUserById(req.auth!.sub);
  if (!me) return res.status(401).json({ error: "Account no longer exists" });
  const parsed = conversationCreateSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Invalid request body" });
  const org = orgOf(me.email);

  // Public channels: created by one person, joinable by the whole org.
  if (parsed.data.kind === "channel") {
    const data = parsed.data;
    const existing = await store.listChannelsByOrg(org);
    if (existing.some((c) => c.name === data.name))
      return res.status(409).json({ error: `#${data.name} already exists — join it instead` });
    const conv: Conversation = {
      id: newId("cv", 12),
      kind: "channel",
      name: data.name,
      topic: data.topic ?? "",
      org,
      memberIds: [me.id],
      memberNames: { [me.id]: me.name },
      createdBy: me.id,
      createdAt: Date.now(),
      lastTs: Date.now(),
      lastPreview: "",
    };
    await store.saveConversation(conv);
    return res.status(201).json({ conversation: conv });
  }

  // Resolve the other members and enforce the same-organization rule.
  const otherIds =
    parsed.data.kind === "dm"
      ? [parsed.data.userId]
      : [...new Set(parsed.data.memberIds)].filter((id) => id !== me.id);
  if (otherIds.length === 0) return res.status(400).json({ error: "Pick at least one person" });
  const others = await Promise.all(otherIds.map((id) => store.getUserById(id)));
  for (const u of others) {
    if (!u) return res.status(404).json({ error: "One of those accounts no longer exists" });
    if (orgOf(u.email) !== org)
      return res.status(403).json({
        error: `${u.name} is outside your organization (@${org}) — messaging is org-only`,
      });
  }
  const members = [me, ...(others as NonNullable<(typeof others)[number]>[])];

  // DMs are unique per pair: reuse the existing conversation when there is one.
  if (parsed.data.kind === "dm") {
    const mine = await store.listConversationsForUser(me.id);
    const existing = mine.find(
      (c) => c.kind === "dm" && c.memberIds.includes(otherIds[0]!)
    );
    if (existing) return res.json({ conversation: existing, existing: true });
  }

  const conv: Conversation = {
    id: newId("cv", 12),
    kind: parsed.data.kind,
    name: parsed.data.kind === "group" ? parsed.data.name : "",
    topic: "",
    org,
    memberIds: members.map((m) => m.id),
    memberNames: Object.fromEntries(members.map((m) => [m.id, m.name])),
    createdBy: me.id,
    createdAt: Date.now(),
    lastTs: Date.now(),
    lastPreview: "",
  };
  await store.saveConversation(conv);

  // Everyone else learns about the new conversation in real time.
  for (const u of others) {
    io.to(`user:${u!.id}`).emit("conv:new", conv);
    if (conv.kind === "group") {
      void notify(
        u!.id,
        "chat.group",
        `${me.name} added you to "${conv.name}"`,
        `Group chat in @${org}`,
        `/messages?c=${conv.id}`
      );
    }
  }
  res.status(201).json({ conversation: conv });
});

app.get("/api/conversations/:id/messages", requireAuth, async (req: AuthedRequest, res) => {
  const conv = await store.getConversation(String(req.params.id).slice(0, 64));
  if (!conv || !conv.memberIds.includes(req.auth!.sub))
    return res.status(404).json({ error: "Conversation not found" });
  const all = await store.getMessages(conv.id);
  // Backfill fields for messages stored before newer features existed.
  for (const m of all) {
    m.attachment ??= null;
    m.reactions ??= {};
    m.parentId ??= null;
    m.replyCount ??= 0;
    m.editedAt ??= null;
    m.deleted ??= false;
  }
  // Cursor pagination, newest page first: ?limit=50&before=<ts of the oldest
  // loaded top-level message>. The page is a window of top-level messages;
  // their thread replies ride along so reply panes are always complete.
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
  const before = Number(req.query.before) || Number.POSITIVE_INFINITY;
  const topLevel = all.filter((m) => !m.parentId && m.ts < before);
  const page = topLevel.slice(-limit);
  const pageIds = new Set(page.map((m) => m.id));
  const messages = all.filter(
    (m) => pageIds.has(m.id) || (m.parentId && pageIds.has(m.parentId))
  );
  res.json({ conversation: conv, messages, hasMore: topLevel.length > page.length });
});

/* ─── REST: public channels (browse / join / leave) ── */

app.get("/api/channels", requireAuth, async (req: AuthedRequest, res) => {
  const me = await store.getUserById(req.auth!.sub);
  if (!me) return res.status(401).json({ error: "Account no longer exists" });
  const channels = await store.listChannelsByOrg(orgOf(me.email));
  res.json({
    channels: channels.map((c) => ({
      id: c.id,
      name: c.name,
      topic: c.topic ?? "",
      members: c.memberIds.length,
      joined: c.memberIds.includes(me.id),
    })),
  });
});

app.post("/api/conversations/:id/join", requireAuth, async (req: AuthedRequest, res) => {
  const me = await store.getUserById(req.auth!.sub);
  if (!me) return res.status(401).json({ error: "Account no longer exists" });
  const conv = await store.getConversation(String(req.params.id).slice(0, 64));
  if (!conv || conv.kind !== "channel" || conv.org !== orgOf(me.email))
    return res.status(404).json({ error: "Channel not found" });
  if (!conv.memberIds.includes(me.id)) {
    conv.memberIds.push(me.id);
    conv.memberNames[me.id] = me.name;
    await store.saveConversation(conv);
  }
  res.json({ conversation: conv });
});

app.post("/api/conversations/:id/leave", requireAuth, async (req: AuthedRequest, res) => {
  const userId = req.auth!.sub;
  const conv = await store.getConversation(String(req.params.id).slice(0, 64));
  if (!conv || !conv.memberIds.includes(userId))
    return res.status(404).json({ error: "Conversation not found" });
  if (conv.kind === "dm") return res.status(400).json({ error: "You can't leave a DM" });
  conv.memberIds = conv.memberIds.filter((id) => id !== userId);
  delete conv.memberNames[userId];
  await store.saveConversation(conv);
  res.json({ ok: true });
});

/* ─── REST: read markers + message search ── */

app.post("/api/conversations/:id/read", requireAuth, async (req: AuthedRequest, res) => {
  const userId = req.auth!.sub;
  const conv = await store.getConversation(String(req.params.id).slice(0, 64));
  if (!conv || !conv.memberIds.includes(userId))
    return res.status(404).json({ error: "Conversation not found" });
  const reads = await store.getReads(userId);
  reads[conv.id] = Date.now();
  await store.saveReads(userId, reads);
  res.json({ ok: true });
});

/** Display name for a conversation from one member's point of view. */
function convLabelFor(conv: Conversation, userId: string): string {
  if (conv.kind !== "dm") return conv.name;
  return (
    Object.entries(conv.memberNames)
      .filter(([id]) => id !== userId)
      .map(([, n]) => n)
      .join(", ") || "Direct message"
  );
}

/* All unread: the actual unread messages, grouped per conversation. */
app.get("/api/me/unread", requireAuth, async (req: AuthedRequest, res) => {
  const userId = req.auth!.sub;
  const conversations = await store.listConversationsForUser(userId);
  const reads = await store.getReads(userId);
  const groups: { convId: string; convName: string; kind: string; messages: DirectMessage[] }[] = [];
  for (const conv of conversations) {
    const marker = reads[conv.id] ?? 0;
    if (conv.lastTs <= marker) continue;
    const messages = (await store.getMessages(conv.id)).filter(
      (m) => m.ts > marker && m.authorId !== userId && !m.parentId && !m.deleted
    );
    if (messages.length === 0) continue;
    groups.push({
      convId: conv.id,
      convName: convLabelFor(conv, userId),
      kind: conv.kind,
      messages: messages.slice(-10),
    });
  }
  groups.sort((a, b) => (b.messages.at(-1)?.ts ?? 0) - (a.messages.at(-1)?.ts ?? 0));
  res.json({ groups: groups.slice(0, 10) });
});

/* Threads I'm part of: I started them or replied in them. */
app.get("/api/me/threads", requireAuth, async (req: AuthedRequest, res) => {
  const userId = req.auth!.sub;
  const conversations = await store.listConversationsForUser(userId);
  const threads: {
    convId: string;
    convName: string;
    parent: DirectMessage;
    replies: DirectMessage[];
    lastTs: number;
  }[] = [];
  for (const conv of conversations) {
    const messages = await store.getMessages(conv.id);
    const parents = messages.filter((m) => !m.parentId && (m.replyCount ?? 0) > 0);
    for (const parent of parents) {
      const replies = messages.filter((m) => m.parentId === parent.id && !m.deleted);
      if (replies.length === 0) continue;
      const involved = parent.authorId === userId || replies.some((r) => r.authorId === userId);
      if (!involved) continue;
      threads.push({
        convId: conv.id,
        convName: convLabelFor(conv, userId),
        parent,
        replies: replies.slice(-3),
        lastTs: replies.at(-1)!.ts,
      });
    }
  }
  threads.sort((a, b) => b.lastTs - a.lastTs);
  res.json({ threads: threads.slice(0, 20) });
});

/* Mentions of me + reactions to my messages. */
app.get("/api/me/mentions", requireAuth, async (req: AuthedRequest, res) => {
  const userId = req.auth!.sub;
  const me = await store.getUserById(userId);
  if (!me) return res.status(401).json({ error: "Account no longer exists" });
  const needle = `@${me.name.toLowerCase()}`;
  const conversations = await store.listConversationsForUser(userId);
  const items: {
    kind: "mention" | "reaction";
    convId: string;
    convName: string;
    message: DirectMessage;
    /** for reactions: emoji and who reacted */
    emoji?: string;
    by?: string[];
    ts: number;
  }[] = [];
  for (const conv of conversations) {
    const messages = await store.getMessages(conv.id);
    for (const m of messages) {
      if (m.deleted) continue;
      const label = convLabelFor(conv, userId);
      if (
        m.authorId !== userId &&
        (m.text.toLowerCase().includes(needle) ||
          m.text.toLowerCase().includes("@channel") ||
          m.text.toLowerCase().includes("@here"))
      ) {
        items.push({ kind: "mention", convId: conv.id, convName: label, message: m, ts: m.ts });
      }
      if (m.authorId === userId && m.reactions) {
        for (const [emoji, ids] of Object.entries(m.reactions)) {
          const others = ids.filter((id) => id !== userId);
          if (others.length === 0) continue;
          items.push({
            kind: "reaction",
            convId: conv.id,
            convName: label,
            message: m,
            emoji,
            by: others.map((id) => conv.memberNames[id] ?? "someone"),
            ts: m.ts,
          });
        }
      }
    }
  }
  items.sort((a, b) => b.ts - a.ts);
  res.json({ items: items.slice(0, 25) });
});

app.get("/api/messages/search", requireAuth, async (req: AuthedRequest, res) => {
  const q = String(req.query.q ?? "").trim().toLowerCase().slice(0, 80);
  if (q.length < 2) return res.json({ results: [] });
  const conversations = await store.listConversationsForUser(req.auth!.sub);
  const results: { message: DirectMessage; convId: string; convName: string }[] = [];
  for (const conv of conversations) {
    const messages = await store.getMessages(conv.id);
    for (const m of messages) {
      if (m.deleted || !m.text.toLowerCase().includes(q)) continue;
      const convName =
        conv.kind === "dm"
          ? Object.entries(conv.memberNames)
              .filter(([id]) => id !== req.auth!.sub)
              .map(([, n]) => n)
              .join(", ") || "Direct message"
          : conv.name;
      results.push({ message: m, convId: conv.id, convName });
    }
  }
  results.sort((a, b) => b.message.ts - a.message.ts);
  res.json({ results: results.slice(0, 25) });
});

/* ─── Socket handling ──────────────────────────────────── */

type AppSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

interface SocketState {
  boardId: string | null;
  user: User | null;
  account: TokenPayload | null;
  role: BoardRole | null;
}

// Authenticate the socket once at connection; guests are allowed (role decided per board).
io.use((socket, next) => {
  const token = socket.handshake.auth?.token as string | undefined;
  (socket.data as SocketState).account = token ? verifyToken(token) : null;
  next();
});

function emitError(socket: AppSocket, code: string, message: string) {
  socket.emit("server:error", { code, message });
}

io.on("connection", (socket: AppSocket) => {
  metrics.connectionsTotal += 1;
  metrics.connectionsCurrent += 1;
  const state = socket.data as SocketState;
  state.boardId ??= null;
  state.user ??= null;
  state.role ??= null;

  // Authenticated users get a personal room so notifications and DMs reach
  // every tab they have open, regardless of which board (if any) it shows.
  if (state.account) {
    socket.join(`user:${state.account.sub}`);
    const userId = state.account.sub;
    void (async () => {
      let org = userOrgCache.get(userId);
      if (!org) {
        const u = await store.getUserById(userId);
        if (!u) return;
        org = orgOf(u.email);
        userOrgCache.set(userId, org);
      }
      socket.join(`org:${org}`);
      const count = (onlineCounts.get(userId) ?? 0) + 1;
      onlineCounts.set(userId, count);
      if (count === 1) io.to(`org:${org}`).emit("org:presence", { userId, online: true });
    })();
  }

  function emitMeta(boardId: string) {
    io.to(boardId)
      .fetchSockets()
      .then((sockets) => {
        for (const s of sockets) {
          const st = s.data as SocketState;
          s.emit("board:meta", {
            canUndo: history.canUndo(boardId),
            canRedo: history.canRedo(boardId),
            role: st.role ?? "viewer",
          });
        }
      })
      .catch(() => {});
  }

  /**
   * Wraps a mutation handler with the full pipeline: authorize (editor+) →
   * validate → rate-limit → snapshot for undo → apply → persist → broadcast.
   * The server stays authoritative: every mutation rebroadcasts full state.
   */
  function mutation<T>(
    schema: ZodSchema<T>,
    apply: (board: Board, data: T) => void,
    opts: { minRole?: BoardRole; undoable?: boolean } = {}
  ) {
    const { minRole = "editor", undoable = true } = opts;
    return async (raw: unknown) => {
      if (!state.boardId || !state.user || !state.role) return;
      if (!roleAtLeast(state.role, minRole))
        return emitError(socket, "forbidden", `You need ${minRole} access for that`);
      const parsed = schema.safeParse(raw);
      if (!parsed.success) {
        metrics.validationErrorsTotal += 1;
        return emitError(socket, "invalid", "Invalid payload");
      }
      if (!mutationLimiter.take(socket.id)) {
        metrics.rateLimitedTotal += 1;
        return emitError(socket, "rate_limited", "Slow down — too many actions");
      }
      try {
        const board = await loadBoard(state.boardId);
        if (!board) return emitError(socket, "not_found", "Board not found");
        const snapshot = structuredClone(board);
        apply(board, parsed.data);
        // Only successful mutations become undo steps — a failed op must not
        // push the current state onto the stack and turn undo into a no-op.
        if (undoable) history.record(state.boardId, snapshot);
        metrics.mutationsTotal += 1;
        scheduleSave(state.boardId, board);
        io.to(state.boardId).emit("board:state", board);
        const latest = board.activity[0];
        if (latest) io.to(state.boardId).emit("activity:new", latest);
        emitMeta(state.boardId);
      } catch (err) {
        if (err instanceof ops.OpError) return emitError(socket, err.code, err.message);
        logger.error("mutation failed", { boardId: state.boardId, err: String(err) });
        emitError(socket, "internal", "Something went wrong");
      }
    };
  }

  socket.on("board:join", async (raw) => {
    const parsed = boardJoinSchema.safeParse(raw);
    if (!parsed.success) {
      metrics.validationErrorsTotal += 1;
      return emitError(socket, "invalid", "Invalid join payload");
    }
    const boardId = parsed.data.boardId;
    const board = boardId === "demo" ? await getDemoBoard() : await loadBoard(boardId);
    if (!board) return emitError(socket, "not_found", "This board does not exist");

    const role = resolveRole(board, state.account);
    if (!role)
      return emitError(socket, "forbidden", "You do not have access to this board");

    // Leave the previous board if re-joining
    if (state.boardId) {
      socket.leave(state.boardId);
      presence.get(state.boardId)?.delete(socket.id);
    }
    state.boardId = boardId;
    state.role = role;
    state.user = {
      id: socket.id,
      // Authenticated users appear under their account name.
      name: state.account?.name ?? parsed.data.user.name,
      color: parsed.data.user.color,
      userId: state.account?.sub ?? null,
      role,
    };
    socket.join(boardId);
    if (!presence.has(boardId)) presence.set(boardId, new Map());
    presence.get(boardId)!.set(socket.id, state.user);

    socket.emit("board:state", board);
    socket.emit("board:meta", {
      canUndo: history.canUndo(boardId),
      canRedo: history.canRedo(boardId),
      role,
    });
    socket.emit("chat:history", await store.getChat(boardId));
    io.to(boardId).emit("presence:update", [...presence.get(boardId)!.values()]);
    logger.debug("joined board", { boardId, user: state.user.name, role });
  });

  socket.on("cursor:move", (raw) => {
    if (!state.boardId) return;
    if (!cursorLimiter.take(socket.id)) return; // silently drop, cursors are best-effort
    const parsed = cursorMoveSchema.safeParse(raw);
    if (!parsed.success) return;
    metrics.cursorPacketsTotal += 1;
    socket.volatile
      .to(state.boardId)
      .emit("cursor:move", { id: socket.id, x: parsed.data.x, y: parsed.data.y });
  });

  /* Chat: any role can talk; separate from board state and undo history. */
  socket.on("chat:send", async (raw) => {
    if (!state.boardId || !state.user) return;
    const parsed = chatSendSchema.safeParse(raw);
    if (!parsed.success) {
      metrics.validationErrorsTotal += 1;
      return emitError(socket, "invalid", "Invalid message");
    }
    if (!mutationLimiter.take(socket.id)) {
      metrics.rateLimitedTotal += 1;
      return emitError(socket, "rate_limited", "Slow down — too many messages");
    }
    const message: ChatMessage = {
      id: newId("msg"),
      userId: state.user.userId,
      author: state.user.name,
      authorColor: state.user.color,
      text: parsed.data.text,
      ts: Date.now(),
    };
    const messages = await store.getChat(state.boardId);
    messages.push(message);
    if (messages.length > 200) messages.splice(0, messages.length - 200);
    scheduleChatSave(state.boardId, messages);
    io.to(state.boardId).emit("chat:new", message);
  });

  /* Org DMs & group chats: account-scoped, independent of any board. */
  socket.on("dm:send", async (raw) => {
    if (!state.account) return emitError(socket, "auth", "Sign in to send messages");
    const parsed = dmSendSchema.safeParse(raw);
    if (!parsed.success) {
      metrics.validationErrorsTotal += 1;
      return emitError(socket, "invalid", "Invalid message");
    }
    if (!mutationLimiter.take(socket.id)) {
      metrics.rateLimitedTotal += 1;
      return emitError(socket, "rate_limited", "Slow down — too many messages");
    }
    const conv = await store.getConversation(parsed.data.convId);
    if (!conv || !conv.memberIds.includes(state.account.sub))
      return emitError(socket, "not_found", "Conversation not found");

    if (!parsed.data.text && !parsed.data.attachment)
      return emitError(socket, "invalid", "Message needs text or a file");

    const messages = await store.getMessages(conv.id);

    // Thread replies attach to a top-level parent (one level deep, like Slack).
    let parent: DirectMessage | undefined;
    if (parsed.data.parentId) {
      parent = messages.find((m) => m.id === parsed.data.parentId && !m.parentId);
      if (!parent) return emitError(socket, "not_found", "That thread no longer exists");
    }

    const message: DirectMessage = {
      id: newId("dm"),
      convId: conv.id,
      authorId: state.account.sub,
      authorName: state.account.name,
      text: parsed.data.text,
      attachment: parsed.data.attachment ?? null,
      reactions: {},
      parentId: parent?.id ?? null,
      replyCount: 0,
      editedAt: null,
      deleted: false,
      ts: Date.now(),
    };
    messages.push(message);
    if (messages.length > MAX_DM_MESSAGES) messages.splice(0, messages.length - MAX_DM_MESSAGES);
    if (parent) parent.replyCount = (parent.replyCount ?? 0) + 1;
    await store.saveMessages(conv.id, messages);

    // Thread replies don't bump the conversation in the sidebar — Slack keeps
    // thread chatter out of the channel's unread state.
    if (!parent) {
      conv.lastTs = message.ts;
      const preview = message.text || `📎 ${message.attachment?.name ?? "file"}`;
      conv.lastPreview = `${message.authorName}: ${preview.slice(0, 80)}`;
      await store.saveConversation(conv);
    }

    // @mentions: match member display names, notify even if they're online.
    // @channel pings every member; @here only the ones currently online.
    const mentioned = new Set<string>();
    if (message.text.includes("@")) {
      const lower = message.text.toLowerCase();
      for (const [id, name] of Object.entries(conv.memberNames)) {
        if (id === state.account.sub) continue;
        if (name && lower.includes(`@${name.toLowerCase()}`)) mentioned.add(id);
      }
      if (lower.includes("@channel") || lower.includes("@here")) {
        const hereOnly = !lower.includes("@channel");
        for (const id of conv.memberIds) {
          if (id === state.account.sub) continue;
          if (hereOnly && !isOnline(id)) continue;
          mentioned.add(id);
        }
      }
    }

    // Thread participants (parent author + repliers) get a reply notification,
    // like Slack's "New reply in a thread you're following".
    const threadFolks = new Set<string>();
    if (parent) {
      threadFolks.add(parent.authorId);
      for (const m of messages) {
        if (m.parentId === parent.id && !m.deleted) threadFolks.add(m.authorId);
      }
    }

    const convLabel = conv.kind === "dm" ? "your DM" : `#${conv.name}`;
    for (const memberId of conv.memberIds) {
      io.to(`user:${memberId}`).emit("dm:new", message);
      if (parent) io.to(`user:${memberId}`).emit("dm:update", parent);
      if (memberId === state.account.sub) continue;
      if (mentioned.has(memberId)) {
        void notify(
          memberId,
          "chat.mention",
          `${message.authorName} mentioned you in ${convLabel}`,
          message.text.slice(0, 100),
          `/messages?c=${conv.id}`
        );
        continue;
      }
      if (parent && threadFolks.has(memberId)) {
        void notify(
          memberId,
          "chat.reply",
          `${message.authorName} replied in a thread in ${convLabel}`,
          (message.text || `📎 ${message.attachment?.name ?? "file"}`).slice(0, 100),
          `/messages?c=${conv.id}`
        );
        continue;
      }
      // Members with no open tab get a persistent notification instead of
      // one bell entry per message for people already watching the thread.
      if (!isOnline(memberId) && !parent) {
        const from = conv.kind === "dm" ? message.authorName : `${message.authorName} in ${convLabel}`;
        void notify(
          memberId,
          "chat.message",
          `New message from ${from}`,
          (message.text || `📎 ${message.attachment?.name ?? "file"}`).slice(0, 100),
          `/messages?c=${conv.id}`
        );
      }
    }
  });

  /* Edit own message (Slack-style, shows an "edited" tag). */
  socket.on("dm:edit", async (raw) => {
    if (!state.account) return;
    const parsed = dmEditSchema.safeParse(raw);
    if (!parsed.success) return emitError(socket, "invalid", "Invalid edit");
    if (!mutationLimiter.take(socket.id)) return;
    const conv = await store.getConversation(parsed.data.convId);
    if (!conv || !conv.memberIds.includes(state.account.sub))
      return emitError(socket, "not_found", "Conversation not found");
    const messages = await store.getMessages(conv.id);
    const message = messages.find((m) => m.id === parsed.data.messageId);
    if (!message || message.deleted) return emitError(socket, "not_found", "Message not found");
    if (message.authorId !== state.account.sub)
      return emitError(socket, "forbidden", "You can only edit your own messages");
    message.text = parsed.data.text;
    message.editedAt = Date.now();
    await store.saveMessages(conv.id, messages);
    for (const memberId of conv.memberIds)
      io.to(`user:${memberId}`).emit("dm:update", message);
  });

  /* Delete own message — tombstoned so thread structure survives. */
  socket.on("dm:delete", async (raw) => {
    if (!state.account) return;
    const parsed = dmDeleteSchema.safeParse(raw);
    if (!parsed.success) return emitError(socket, "invalid", "Invalid delete");
    if (!mutationLimiter.take(socket.id)) return;
    const conv = await store.getConversation(parsed.data.convId);
    if (!conv || !conv.memberIds.includes(state.account.sub))
      return emitError(socket, "not_found", "Conversation not found");
    const messages = await store.getMessages(conv.id);
    const message = messages.find((m) => m.id === parsed.data.messageId);
    if (!message) return emitError(socket, "not_found", "Message not found");
    if (message.authorId !== state.account.sub)
      return emitError(socket, "forbidden", "You can only delete your own messages");
    message.deleted = true;
    message.text = "";
    message.attachment = null;
    message.reactions = {};
    await store.saveMessages(conv.id, messages);
    for (const memberId of conv.memberIds)
      io.to(`user:${memberId}`).emit("dm:update", message);
  });

  /* Typing indicator — fire-and-forget relay to the other members. */
  socket.on("dm:typing", async (raw) => {
    if (!state.account) return;
    const parsed = dmTypingSchema.safeParse(raw);
    if (!parsed.success) return;
    if (!cursorLimiter.take(socket.id)) return;
    const conv = await store.getConversation(parsed.data.convId);
    if (!conv || !conv.memberIds.includes(state.account.sub)) return;
    for (const memberId of conv.memberIds) {
      if (memberId === state.account.sub) continue;
      io.to(`user:${memberId}`).emit("dm:typing", {
        convId: conv.id,
        userId: state.account.sub,
        name: state.account.name,
      });
    }
  });

  /* ── Calls: the server only relays signaling; audio/video is peer-to-peer ── */

  const joinedCalls = new Set<string>();

  async function broadcastCallCount(convId: string) {
    const conv = await store.getConversation(convId);
    if (!conv) return;
    const count = calls.get(convId)?.size ?? 0;
    for (const memberId of conv.memberIds)
      io.to(`user:${memberId}`).emit("call:count", { convId, count });
  }

  function leaveCall(convId: string) {
    const room = calls.get(convId);
    if (!room?.has(socket.id)) return;
    room.delete(socket.id);
    if (room.size === 0) calls.delete(convId);
    joinedCalls.delete(convId);
    for (const peerId of room.keys())
      io.to(peerId).emit("call:peer-left", { convId, id: socket.id });
    if (state.account) trackBusy(state.account.sub, -1);
    if (!meetings.has(convId)) void broadcastCallCount(convId);
  }

  socket.on("call:join", async (raw) => {
    if (!state.account) return emitError(socket, "auth", "Sign in to join calls");
    const parsed = callJoinSchema.safeParse(raw);
    if (!parsed.success) return emitError(socket, "invalid", "Invalid call payload");

    // The room is either a standalone meeting (join by code — anyone signed
    // in with the link may enter, like Google Meet) or a conversation call.
    const roomId = parsed.data.convId;
    let meeting = meetings.get(roomId) ?? null;
    if (!meeting && MEETING_CODE_RE.test(roomId)) {
      const me = await store.getUserById(state.account.sub);
      if (me) meeting = reviveMeeting(roomId, { id: me.id, name: me.name }, orgOf(me.email));
    }
    let conv: Conversation | null = null;
    if (!meeting) {
      conv = (await store.getConversation(roomId)) ?? null;
      if (!conv || !conv.memberIds.includes(state.account.sub))
        return emitError(socket, "not_found", "Meeting or conversation not found");
    }

    if (!calls.has(roomId)) calls.set(roomId, new Map());
    const room = calls.get(roomId)!;
    const cap = meeting ? 12 : 8;
    if (room.size >= cap) return emitError(socket, "limit", `Calls support up to ${cap} people`);
    const me: CallPeerInfo = { id: socket.id, userId: state.account.sub, name: state.account.name };
    const isFirst = room.size === 0;
    const existing = [...room.values()];
    room.set(socket.id, me);
    joinedCalls.add(roomId);
    trackBusy(state.account.sub, 1);

    // Joiner gets the current roster and will send WebRTC offers to each peer.
    socket.emit("call:peers", { convId: roomId, peers: existing });
    for (const peer of existing)
      io.to(peer.id).emit("call:peer-joined", { convId: roomId, peer: me });

    if (isFirst && conv) {
      const label = conv.kind === "group" ? `"${conv.name}"` : "your chat";
      for (const memberId of conv.memberIds) {
        if (memberId === state.account.sub) continue;
        void notify(
          memberId,
          "call.started",
          `${state.account.name} started a call in ${label}`,
          "Click to join",
          `/messages?c=${conv.id}`
        );
      }
    }
    if (conv) void broadcastCallCount(roomId);
  });

  socket.on("call:leave", (raw) => {
    const parsed = callJoinSchema.safeParse(raw);
    if (parsed.success) leaveCall(parsed.data.convId);
  });

  socket.on("call:signal", (raw) => {
    const parsed = callSignalSchema.safeParse(raw);
    if (!parsed.success) return;
    const room = calls.get(parsed.data.convId);
    // Both ends must actually be in the call — no relaying to arbitrary sockets.
    if (!room?.has(socket.id) || !room.has(parsed.data.to)) return;
    io.to(parsed.data.to).emit("call:signal", {
      convId: parsed.data.convId,
      from: socket.id,
      data: parsed.data.data,
    });
  });

  /* Emoji reactions: toggle per user, broadcast the updated reaction map. */
  socket.on("dm:react", async (raw) => {
    if (!state.account) return;
    const parsed = dmReactSchema.safeParse(raw);
    if (!parsed.success) return emitError(socket, "invalid", "Invalid reaction");
    if (!mutationLimiter.take(socket.id)) return;
    const conv = await store.getConversation(parsed.data.convId);
    if (!conv || !conv.memberIds.includes(state.account.sub))
      return emitError(socket, "not_found", "Conversation not found");
    const messages = await store.getMessages(conv.id);
    const message = messages.find((m) => m.id === parsed.data.messageId);
    if (!message) return emitError(socket, "not_found", "Message not found");
    message.reactions ??= {};
    const uid = state.account.sub;
    const list = message.reactions[parsed.data.emoji] ?? [];
    message.reactions[parsed.data.emoji] = list.includes(uid)
      ? list.filter((id) => id !== uid)
      : [...list, uid];
    if (message.reactions[parsed.data.emoji]!.length === 0)
      delete message.reactions[parsed.data.emoji];
    await store.saveMessages(conv.id, messages);
    for (const memberId of conv.memberIds) {
      io.to(`user:${memberId}`).emit("dm:react", {
        convId: conv.id,
        messageId: message.id,
        reactions: message.reactions,
      });
    }
    // Notify the author when a reaction is added (not when it's toggled off).
    const added = message.reactions[parsed.data.emoji]?.includes(uid) === true;
    if (added && message.authorId !== uid) {
      const convLabel = conv.kind === "dm" ? "your DM" : `#${conv.name}`;
      void notify(
        message.authorId,
        "chat.reaction",
        `${state.account.name} reacted ${parsed.data.emoji} to your message in ${convLabel}`,
        message.text.slice(0, 100) || "📎 your file",
        `/messages?c=${conv.id}`
      );
    }
  });

  socket.on(
    "board:rename",
    mutation(boardRenameSchema, (b, d) => ops.renameBoard(b, state.user!, d.name))
  );
  socket.on(
    "card:create",
    mutation(cardCreateSchema, (b, d) => ops.createCard(b, state.user!, d.columnId, d.title))
  );
  socket.on(
    "card:update",
    mutation(cardUpdateSchema, (b, d) => ops.updateCard(b, state.user!, d.cardId, d.patch))
  );
  socket.on(
    "card:move",
    mutation(cardMoveSchema, (b, d) =>
      ops.moveCard(b, state.user!, d.cardId, d.from, d.to, d.index)
    )
  );
  socket.on(
    "card:delete",
    mutation(cardDeleteSchema, (b, d) => ops.deleteCard(b, state.user!, d.cardId))
  );
  socket.on(
    "card:comment",
    mutation(cardCommentSchema, (b, d) => ops.commentOnCard(b, state.user!, d.cardId, d.text))
  );

  /* Assignment & locking: content-adjacent security, so never undoable —
   * otherwise an editor could Ctrl+Z themselves back onto a locked card. */
  socket.on(
    "card:assign",
    mutation(cardAssignSchema, (b, d) => ops.assignCard(b, state.user!, d.cardId, d.userId), {
      undoable: false,
    })
  );
  socket.on(
    "card:unassign",
    mutation(cardUnassignSchema, (b, d) => ops.unassignCard(b, state.user!, d.cardId, d.userId), {
      undoable: false,
    })
  );
  socket.on(
    "card:set-lock",
    mutation(cardLockSchema, (b, d) => ops.setCardLock(b, state.user!, d.cardId, d.locked), {
      undoable: false,
    })
  );
  socket.on(
    "column:create",
    mutation(columnCreateSchema, (b, d) => ops.createColumn(b, state.user!, d.title))
  );
  socket.on(
    "column:rename",
    mutation(columnRenameSchema, (b, d) => ops.renameColumn(b, state.user!, d.columnId, d.title))
  );
  socket.on(
    "column:move",
    mutation(columnMoveSchema, (b, d) => ops.moveColumn(b, state.user!, d.columnId, d.index))
  );
  socket.on(
    "column:delete",
    mutation(columnDeleteSchema, (b, d) => ops.deleteColumn(b, state.user!, d.columnId))
  );
  socket.on(
    "column:set-wip",
    mutation(columnSetWipSchema, (b, d) => ops.setWipLimit(b, state.user!, d.columnId, d.limit))
  );
  socket.on(
    "checklist:add",
    mutation(checklistAddSchema, (b, d) => ops.addChecklistItem(b, state.user!, d.cardId, d.text))
  );
  socket.on(
    "checklist:toggle",
    mutation(checklistToggleSchema, (b, d) =>
      ops.toggleChecklistItem(b, state.user!, d.cardId, d.itemId)
    )
  );
  socket.on(
    "checklist:remove",
    mutation(checklistRemoveSchema, (b, d) =>
      ops.removeChecklistItem(b, state.user!, d.cardId, d.itemId)
    )
  );

  /* Lightweight presence relays: volatile, no persistence, no undo. */
  socket.on("card:focus", (raw) => {
    if (!state.boardId) return;
    const parsed = cardFocusSchema.safeParse(raw);
    if (!parsed.success) return;
    socket.to(state.boardId).emit("card:focus", { id: socket.id, cardId: parsed.data.cardId });
  });

  socket.on("chat:typing", () => {
    if (!state.boardId || !state.user) return;
    if (!cursorLimiter.take(socket.id)) return;
    socket.volatile
      .to(state.boardId)
      .emit("chat:typing", { id: socket.id, name: state.user.name });
  });

  /* Member management: owner only, never undoable (security must not time-travel). */
  socket.on(
    "member:set-role",
    mutation(
      memberSetRoleSchema,
      (b, d) => {
        ops.setMemberRole(b, state.user!, d.userId, d.role);
        syncLiveRoles(b);
      },
      { minRole: "owner", undoable: false }
    )
  );
  socket.on(
    "member:remove",
    mutation(
      memberRemoveSchema,
      (b, d) => {
        ops.removeMember(b, state.user!, d.userId);
        void kickUser(b, d.userId);
      },
      { minRole: "owner", undoable: false }
    )
  );
  socket.on(
    "board:set-link-access",
    mutation(linkAccessSchema, (b, d) => ops.setLinkAccess(b, state.user!, d.access), {
      minRole: "owner",
      undoable: false,
    })
  );

  /** After a role change, update live sockets of that user so enforcement is immediate. */
  function syncLiveRoles(board: Board) {
    io.to(board.id)
      .fetchSockets()
      .then((sockets) => {
        const room = presence.get(board.id);
        for (const s of sockets) {
          const st = s.data as SocketState;
          if (!st.account) continue;
          const member = board.members[st.account.sub];
          if (member && st.role !== member.role) {
            st.role = member.role;
            if (st.user) st.user.role = member.role;
            if (st.user && room) room.set(s.id, st.user);
          }
        }
        if (room) io.to(board.id).emit("presence:update", [...room.values()]);
      })
      .catch(() => {});
  }

  /** Removed members lose access instantly, not on next refresh. */
  async function kickUser(board: Board, userId: string) {
    const sockets = await io.to(board.id).fetchSockets();
    const room = presence.get(board.id);
    for (const s of sockets) {
      const st = s.data as SocketState;
      if (st.account?.sub !== userId) continue;
      st.boardId = null;
      st.role = null;
      s.leave(board.id);
      room?.delete(s.id);
      s.emit("server:error", { code: "removed", message: "You were removed from this board" });
    }
    if (room) io.to(board.id).emit("presence:update", [...room.values()]);
  }

  async function timeTravel(direction: "undo" | "redo") {
    if (!state.boardId || !state.user || !state.role) return;
    if (!roleAtLeast(state.role, "editor")) return;
    if (!mutationLimiter.take(socket.id)) return;
    const current = await loadBoard(state.boardId);
    if (!current) return;
    const next =
      direction === "undo"
        ? history.undo(state.boardId, current)
        : history.redo(state.boardId, current);
    if (!next) return;
    // Membership and sharing settings must never time-travel.
    next.ownerId = current.ownerId;
    next.members = current.members;
    next.linkAccess = current.linkAccess;
    // Same for per-card assignment/locks: undo must not reopen a locked card.
    for (const [id, card] of Object.entries(next.cards)) {
      const cur = current.cards[id];
      if (cur) {
        card.assignees = cur.assignees;
        card.locked = cur.locked;
      }
    }
    const entry =
      direction === "undo"
        ? { type: "board.undo" as const, msg: "undid the last change" }
        : { type: "board.redo" as const, msg: "redid a change" };
    next.activity.unshift({
      id: newId("a"),
      type: entry.type,
      actor: state.user.name,
      actorColor: state.user.color,
      message: entry.msg,
      ts: Date.now(),
    });
    // Cancel any pending debounced save of the pre-undo state, then persist immediately.
    clearTimeout(saveTimers.get(state.boardId));
    saveTimers.delete(state.boardId);
    await store.saveBoard(state.boardId, next);
    io.to(state.boardId).emit("board:state", next);
    io.to(state.boardId).emit("activity:new", next.activity[0]!);
    emitMeta(state.boardId);
  }
  socket.on("board:undo", () => void timeTravel("undo"));
  socket.on("board:redo", () => void timeTravel("redo"));

  socket.on("disconnect", () => {
    metrics.connectionsCurrent -= 1;
    mutationLimiter.drop(socket.id);
    cursorLimiter.drop(socket.id);
    for (const convId of [...joinedCalls]) leaveCall(convId);
    if (state.account) {
      const userId = state.account.sub;
      const count = Math.max(0, (onlineCounts.get(userId) ?? 1) - 1);
      if (count === 0) {
        onlineCounts.delete(userId);
        const org = userOrgCache.get(userId);
        if (org) io.to(`org:${org}`).emit("org:presence", { userId, online: false });
      } else {
        onlineCounts.set(userId, count);
      }
    }
    if (!state.boardId) return;
    const room = presence.get(state.boardId);
    if (!room) return;
    room.delete(socket.id);
    if (room.size === 0) {
      presence.delete(state.boardId);
      history.drop(state.boardId); // free undo memory once a board is empty
    } else {
      io.to(state.boardId).emit("presence:update", [...room.values()]);
    }
    io.to(state.boardId).emit("cursor:leave", { id: socket.id });
  });
});

/* ─── Reminder sweep ───────────────────────────────────────
   Every 30s: fire due personal reminders, warn participants 10 minutes
   before a meeting starts, and nudge assignees about tasks that are due
   within the hour (or freshly overdue). Each source is deduped: reminders
   get a firedAt stamp, cards a dueNotifiedAt stamp, meetings an in-memory
   set (the 10-minute window makes restart duplicates harmless). */

const SWEEP_MS = 30_000;
const EVENT_LEAD_MS = 10 * 60_000;
const TASK_LEAD_MS = 60 * 60_000;
const TASK_OVERDUE_GRACE_MS = 24 * 3_600_000;
const remindedEvents = new Set<string>();

function minutesLabel(deltaMs: number): string {
  const min = Math.round(Math.abs(deltaMs) / 60_000);
  if (min < 60) return `${Math.max(1, min)} min`;
  return `${Math.round(min / 60)} h`;
}

async function reminderSweep(): Promise<void> {
  const now = Date.now();

  // 1 — personal reminders
  for (const r of await store.listDueReminders(now)) {
    r.firedAt = now;
    await store.saveReminder(r);
    void notify(r.userId, "reminder", `Reminder: ${r.title}`, r.note || "It's time.", "/calendar");
  }

  // 2 — meetings starting soon
  for (const ev of await store.listEventsStartingBetween(now, now + EVENT_LEAD_MS)) {
    if (remindedEvents.has(ev.id)) continue;
    remindedEvents.add(ev.id);
    const link = ev.meetingCode ? `/meet/${ev.meetingCode}` : "/calendar";
    const body = `Starts in ${minutesLabel(ev.startTs - now)} · ${ev.durationMin} min`;
    for (const uid of ev.participantIds)
      void notify(uid, "event.reminder", `"${ev.title}" is starting soon`, body, link);
  }
  if (remindedEvents.size > 2000) remindedEvents.clear();

  // 3 — assigned tasks coming due (skip cards sitting in a done-ish column)
  for (const board of await store.listAllBoards()) {
    const doneCardIds = new Set(
      board.columns
        .filter((c) => /done|shipped|resolved|complete/i.test(c.title))
        .flatMap((c) => c.cardIds)
    );
    let changed = false;
    for (const card of Object.values(board.cards)) {
      if (!card.dueDate || card.dueNotifiedAt || !card.assignees.length) continue;
      if (doneCardIds.has(card.id)) continue;
      const delta = card.dueDate - now;
      if (delta > TASK_LEAD_MS || delta < -TASK_OVERDUE_GRACE_MS) continue;
      card.dueNotifiedAt = now;
      changed = true;
      const title =
        delta >= 0 ? `"${card.title}" is due in ${minutesLabel(delta)}` : `"${card.title}" is overdue`;
      for (const uid of card.assignees)
        void notify(uid, "task.due", title, `On ${board.name}`, `/board/${board.id}`);
    }
    if (changed) await store.saveBoard(board.id, board);
  }
}

const sweepTimer = setInterval(() => {
  reminderSweep().catch((err) => logger.error("reminder sweep failed", { err: String(err) }));
}, SWEEP_MS);
sweepTimer.unref();

/* ─── Lifecycle ────────────────────────────────────────── */

/**
 * Retry EADDRINUSE a few times: during `tsx watch` restarts the previous
 * process may still be draining its graceful shutdown when we try to bind.
 */
function listenWithRetry(attempt = 0) {
  httpServer.once("error", (err: NodeJS.ErrnoException) => {
    if (err.code === "EADDRINUSE" && attempt < 20) {
      logger.warn(`port ${config.PORT} busy, retrying (${attempt + 1}/20)`);
      setTimeout(() => listenWithRetry(attempt + 1), 500);
    } else {
      throw err;
    }
  });
  httpServer.listen(config.PORT, () => logger.info(`liveboard server on :${config.PORT}`));
}
listenWithRetry();

async function shutdown(signal: string) {
  logger.info(`${signal} received, shutting down`);
  clearInterval(sweepTimer);
  // Flush pending debounced saves before exit
  for (const t of saveTimers.values()) clearTimeout(t);
  for (const t of chatTimers.values()) clearTimeout(t);
  io.close();
  await store.close();
  httpServer.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
