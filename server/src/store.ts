// Storage layer with graceful degradation:
//   DATABASE_URL set  -> Postgres (JSONB snapshot per board, upsert writes)
//   otherwise         -> in-memory Map (zero-setup demos and tests)
import pg from "pg";
import type {
  AppNotification,
  Board,
  BoardRole,
  ChatMessage,
  Conversation,
  DirectMessage,
  OrgEvent,
  OrgRole,
  Reminder,
  UserStatus,
} from "@liveboard/shared";
import { logger } from "./logger.js";

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  passHash: string;
  createdAt: number;
  role: OrgRole;
  status: UserStatus;
  statusText: string;
  title: string;
  avatarUrl: string | null;
  disabled: boolean;
}

/** Fill profile fields for records created before the profile feature shipped. */
export function normalizeUser(u: Partial<UserRecord> & Pick<UserRecord, "id" | "email" | "name" | "passHash" | "createdAt">): UserRecord {
  return {
    ...u,
    role: u.role === "superadmin" ? "superadmin" : "member",
    status: u.status ?? "active",
    statusText: u.statusText ?? "",
    title: u.title ?? "",
    avatarUrl: u.avatarUrl ?? null,
    disabled: u.disabled ?? false,
  };
}

export interface InviteRecord {
  token: string;
  boardId: string;
  role: Exclude<BoardRole, "owner">;
  createdBy: string;
  createdAt: number;
}

export interface BoardSummary {
  id: string;
  name: string;
  role: BoardRole;
}

export interface BoardStore {
  getBoard(id: string): Promise<Board | null>;
  saveBoard(id: string, board: Board): Promise<void>;
  deleteBoard(id: string): Promise<void>;
  listBoardsForUser(userId: string): Promise<BoardSummary[]>;

  getUserByEmail(email: string): Promise<UserRecord | null>;
  getUserById(id: string): Promise<UserRecord | null>;
  createUser(user: UserRecord): Promise<void>;
  /** Persist profile / role / status changes on an existing account. */
  updateUser(user: UserRecord): Promise<void>;
  /** Everyone whose email ends in @org — the organization directory. */
  listUsersByOrg(org: string): Promise<UserRecord[]>;

  createInvite(invite: InviteRecord): Promise<void>;
  getInvite(token: string): Promise<InviteRecord | null>;

  getChat(boardId: string): Promise<ChatMessage[]>;
  saveChat(boardId: string, messages: ChatMessage[]): Promise<void>;

  getConversation(id: string): Promise<Conversation | null>;
  saveConversation(conv: Conversation): Promise<void>;
  listConversationsForUser(userId: string): Promise<Conversation[]>;
  /** Public channels of an org — for the channel browser (join without invite). */
  listChannelsByOrg(org: string): Promise<Conversation[]>;
  /** convId -> last-read timestamp, per user (unread counts). */
  getReads(userId: string): Promise<Record<string, number>>;
  saveReads(userId: string, reads: Record<string, number>): Promise<void>;
  getMessages(convId: string): Promise<DirectMessage[]>;
  saveMessages(convId: string, messages: DirectMessage[]): Promise<void>;

  getNotifications(userId: string): Promise<AppNotification[]>;
  saveNotifications(userId: string, items: AppNotification[]): Promise<void>;

  saveEvent(event: OrgEvent): Promise<void>;
  getEvent(id: string): Promise<OrgEvent | null>;
  deleteEvent(id: string): Promise<void>;
  /** Events the user participates in, overlapping [fromTs, toTs]. */
  listEventsForUser(userId: string, fromTs: number, toTs: number): Promise<OrgEvent[]>;
  /** All events starting inside [fromTs, toTs] — the reminder sweep. */
  listEventsStartingBetween(fromTs: number, toTs: number): Promise<OrgEvent[]>;

  saveReminder(reminder: Reminder): Promise<void>;
  deleteReminder(id: string): Promise<void>;
  listRemindersForUser(userId: string): Promise<Reminder[]>;
  /** Unfired reminders whose time has come — the reminder sweep. */
  listDueReminders(nowTs: number): Promise<Reminder[]>;

  /** Every board — used by the due-task sweep. Fine at demo scale. */
  listAllBoards(): Promise<Board[]>;

  close(): Promise<void>;
}

function summarize(board: Board, userId: string): BoardSummary | null {
  const member = board.members[userId];
  if (!member) return null;
  return { id: board.id, name: board.name, role: member.role };
}

export class MemoryStore implements BoardStore {
  private boards = new Map<string, Board>();
  private users = new Map<string, UserRecord>(); // by id
  private usersByEmail = new Map<string, UserRecord>();
  private invites = new Map<string, InviteRecord>();
  private chats = new Map<string, ChatMessage[]>();
  private conversations = new Map<string, Conversation>();
  private dms = new Map<string, DirectMessage[]>();
  private notifications = new Map<string, AppNotification[]>();
  private events = new Map<string, OrgEvent>();
  private reads = new Map<string, Record<string, number>>();
  private reminders = new Map<string, Reminder>();

  async getBoard(id: string): Promise<Board | null> {
    return this.boards.get(id) ?? null;
  }
  async saveBoard(id: string, board: Board): Promise<void> {
    this.boards.set(id, board);
  }
  async deleteBoard(id: string): Promise<void> {
    this.boards.delete(id);
    this.chats.delete(id);
  }
  async listBoardsForUser(userId: string): Promise<BoardSummary[]> {
    const out: BoardSummary[] = [];
    for (const board of this.boards.values()) {
      const s = summarize(board, userId);
      if (s) out.push(s);
    }
    return out;
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    const u = this.usersByEmail.get(email);
    return u ? normalizeUser(u) : null;
  }
  async getUserById(id: string): Promise<UserRecord | null> {
    const u = this.users.get(id);
    return u ? normalizeUser(u) : null;
  }
  async createUser(user: UserRecord): Promise<void> {
    this.users.set(user.id, user);
    this.usersByEmail.set(user.email, user);
  }
  async updateUser(user: UserRecord): Promise<void> {
    this.users.set(user.id, user);
    this.usersByEmail.set(user.email, user);
  }

  async createInvite(invite: InviteRecord): Promise<void> {
    this.invites.set(invite.token, invite);
  }
  async getInvite(token: string): Promise<InviteRecord | null> {
    return this.invites.get(token) ?? null;
  }

  async getChat(boardId: string): Promise<ChatMessage[]> {
    return this.chats.get(boardId) ?? [];
  }
  async saveChat(boardId: string, messages: ChatMessage[]): Promise<void> {
    this.chats.set(boardId, messages);
  }

  async listUsersByOrg(org: string): Promise<UserRecord[]> {
    const suffix = `@${org}`;
    return [...this.users.values()]
      .filter((u) => u.email.endsWith(suffix))
      .map((u) => normalizeUser(u));
  }

  async getConversation(id: string): Promise<Conversation | null> {
    return this.conversations.get(id) ?? null;
  }
  async saveConversation(conv: Conversation): Promise<void> {
    this.conversations.set(conv.id, conv);
  }
  async listConversationsForUser(userId: string): Promise<Conversation[]> {
    return [...this.conversations.values()]
      .filter((c) => c.memberIds.includes(userId))
      .sort((a, b) => b.lastTs - a.lastTs);
  }
  async listChannelsByOrg(org: string): Promise<Conversation[]> {
    return [...this.conversations.values()]
      .filter((c) => c.kind === "channel" && c.org === org)
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  async getReads(userId: string): Promise<Record<string, number>> {
    return this.reads.get(userId) ?? {};
  }
  async saveReads(userId: string, reads: Record<string, number>): Promise<void> {
    this.reads.set(userId, reads);
  }
  async getMessages(convId: string): Promise<DirectMessage[]> {
    return this.dms.get(convId) ?? [];
  }
  async saveMessages(convId: string, messages: DirectMessage[]): Promise<void> {
    this.dms.set(convId, messages);
  }

  async getNotifications(userId: string): Promise<AppNotification[]> {
    return this.notifications.get(userId) ?? [];
  }
  async saveNotifications(userId: string, items: AppNotification[]): Promise<void> {
    this.notifications.set(userId, items);
  }

  async saveEvent(event: OrgEvent): Promise<void> {
    this.events.set(event.id, event);
  }
  async getEvent(id: string): Promise<OrgEvent | null> {
    return this.events.get(id) ?? null;
  }
  async deleteEvent(id: string): Promise<void> {
    this.events.delete(id);
  }
  async listEventsForUser(userId: string, fromTs: number, toTs: number): Promise<OrgEvent[]> {
    return [...this.events.values()]
      .filter(
        (e) =>
          e.participantIds.includes(userId) &&
          e.startTs + e.durationMin * 60_000 >= fromTs &&
          e.startTs <= toTs
      )
      .sort((a, b) => a.startTs - b.startTs);
  }
  async listEventsStartingBetween(fromTs: number, toTs: number): Promise<OrgEvent[]> {
    return [...this.events.values()].filter((e) => e.startTs >= fromTs && e.startTs <= toTs);
  }

  async saveReminder(reminder: Reminder): Promise<void> {
    this.reminders.set(reminder.id, reminder);
  }
  async deleteReminder(id: string): Promise<void> {
    this.reminders.delete(id);
  }
  async listRemindersForUser(userId: string): Promise<Reminder[]> {
    return [...this.reminders.values()]
      .filter((r) => r.userId === userId)
      .sort((a, b) => a.remindAt - b.remindAt);
  }
  async listDueReminders(nowTs: number): Promise<Reminder[]> {
    return [...this.reminders.values()].filter((r) => !r.firedAt && r.remindAt <= nowTs);
  }

  async listAllBoards(): Promise<Board[]> {
    return [...this.boards.values()];
  }

  async close(): Promise<void> {}
}

export class PostgresStore implements BoardStore {
  private pool: pg.Pool;
  private cache = new Map<string, Board>(); // hot cache; Postgres is the durable copy
  private chatCache = new Map<string, ChatMessage[]>();

  constructor(url: string) {
    this.pool = new pg.Pool({ connectionString: url, max: 5 });
  }

  async init(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS boards (
        id TEXT PRIMARY KEY,
        data JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        pass_hash TEXT NOT NULL,
        created_at BIGINT NOT NULL,
        role TEXT NOT NULL DEFAULT 'member',
        status TEXT NOT NULL DEFAULT 'active',
        status_text TEXT NOT NULL DEFAULT '',
        title TEXT NOT NULL DEFAULT '',
        avatar_url TEXT,
        disabled BOOLEAN NOT NULL DEFAULT false
      );
      ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'member';
      ALTER TABLE users ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active';
      ALTER TABLE users ADD COLUMN IF NOT EXISTS status_text TEXT NOT NULL DEFAULT '';
      ALTER TABLE users ADD COLUMN IF NOT EXISTS title TEXT NOT NULL DEFAULT '';
      ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS disabled BOOLEAN NOT NULL DEFAULT false;
      CREATE TABLE IF NOT EXISTS invites (
        token TEXT PRIMARY KEY,
        board_id TEXT NOT NULL,
        role TEXT NOT NULL,
        created_by TEXT NOT NULL,
        created_at BIGINT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS chats (
        board_id TEXT PRIMARY KEY,
        data JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        data JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS conv_messages (
        conv_id TEXT PRIMARY KEY,
        data JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS notifications (
        user_id TEXT PRIMARY KEY,
        data JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY,
        data JSONB NOT NULL,
        start_ts BIGINT NOT NULL,
        end_ts BIGINT NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS conv_reads (
        user_id TEXT PRIMARY KEY,
        data JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS reminders (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        data JSONB NOT NULL,
        remind_at BIGINT NOT NULL,
        fired_at BIGINT,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS reminders_due_idx ON reminders (remind_at) WHERE fired_at IS NULL;
    `);
  }

  async getBoard(id: string): Promise<Board | null> {
    const cached = this.cache.get(id);
    if (cached) return cached;
    const { rows } = await this.pool.query("SELECT data FROM boards WHERE id = $1", [id]);
    if (!rows.length) return null;
    const board = rows[0].data as Board;
    this.cache.set(id, board);
    return board;
  }

  async saveBoard(id: string, board: Board): Promise<void> {
    this.cache.set(id, board);
    try {
      await this.pool.query(
        `INSERT INTO boards (id, data, updated_at) VALUES ($1, $2, now())
         ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = now()`,
        [id, board]
      );
    } catch (err) {
      logger.error("postgres save failed", { boardId: id, err: String(err) });
    }
  }

  async deleteBoard(id: string): Promise<void> {
    this.cache.delete(id);
    this.chatCache.delete(id);
    await this.pool.query("DELETE FROM boards WHERE id = $1", [id]);
    await this.pool.query("DELETE FROM chats WHERE board_id = $1", [id]);
  }

  async listBoardsForUser(userId: string): Promise<BoardSummary[]> {
    const { rows } = await this.pool.query(
      `SELECT data->>'id' AS id, data->>'name' AS name,
              data->'members'->$1->>'role' AS role
       FROM boards WHERE data->'members' ? $1`,
      [userId]
    );
    return rows.map((r) => ({ id: r.id, name: r.name, role: r.role as BoardRole }));
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    const { rows } = await this.pool.query("SELECT * FROM users WHERE email = $1", [email]);
    return rows.length ? this.rowToUser(rows[0]) : null;
  }
  async getUserById(id: string): Promise<UserRecord | null> {
    const { rows } = await this.pool.query("SELECT * FROM users WHERE id = $1", [id]);
    return rows.length ? this.rowToUser(rows[0]) : null;
  }
  private rowToUser(row: Record<string, unknown>): UserRecord {
    return normalizeUser({
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      passHash: String(row.pass_hash),
      createdAt: Number(row.created_at),
      role: row.role === "superadmin" ? "superadmin" : "member",
      status: (row.status as UserStatus) ?? "active",
      statusText: typeof row.status_text === "string" ? row.status_text : "",
      title: typeof row.title === "string" ? row.title : "",
      avatarUrl: typeof row.avatar_url === "string" ? row.avatar_url : null,
      disabled: Boolean(row.disabled),
    });
  }
  async createUser(user: UserRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO users (id, email, name, pass_hash, created_at, role, status, status_text, title, avatar_url, disabled)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        user.id, user.email, user.name, user.passHash, user.createdAt,
        user.role, user.status, user.statusText, user.title, user.avatarUrl, user.disabled,
      ]
    );
  }
  async updateUser(user: UserRecord): Promise<void> {
    await this.pool.query(
      `UPDATE users SET name = $2, pass_hash = $3, role = $4, status = $5,
         status_text = $6, title = $7, avatar_url = $8, disabled = $9
       WHERE id = $1`,
      [
        user.id, user.name, user.passHash, user.role, user.status,
        user.statusText, user.title, user.avatarUrl, user.disabled,
      ]
    );
  }

  async createInvite(invite: InviteRecord): Promise<void> {
    await this.pool.query(
      "INSERT INTO invites (token, board_id, role, created_by, created_at) VALUES ($1, $2, $3, $4, $5)",
      [invite.token, invite.boardId, invite.role, invite.createdBy, invite.createdAt]
    );
  }
  async getInvite(token: string): Promise<InviteRecord | null> {
    const { rows } = await this.pool.query("SELECT * FROM invites WHERE token = $1", [token]);
    if (!rows.length) return null;
    const r = rows[0];
    return {
      token: String(r.token),
      boardId: String(r.board_id),
      role: r.role as InviteRecord["role"],
      createdBy: String(r.created_by),
      createdAt: Number(r.created_at),
    };
  }

  async getChat(boardId: string): Promise<ChatMessage[]> {
    const cached = this.chatCache.get(boardId);
    if (cached) return cached;
    const { rows } = await this.pool.query("SELECT data FROM chats WHERE board_id = $1", [boardId]);
    const messages = rows.length ? (rows[0].data as ChatMessage[]) : [];
    this.chatCache.set(boardId, messages);
    return messages;
  }
  async saveChat(boardId: string, messages: ChatMessage[]): Promise<void> {
    this.chatCache.set(boardId, messages);
    try {
      await this.pool.query(
        `INSERT INTO chats (board_id, data, updated_at) VALUES ($1, $2, now())
         ON CONFLICT (board_id) DO UPDATE SET data = $2, updated_at = now()`,
        [boardId, JSON.stringify(messages)]
      );
    } catch (err) {
      logger.error("postgres chat save failed", { boardId, err: String(err) });
    }
  }

  async listUsersByOrg(org: string): Promise<UserRecord[]> {
    const { rows } = await this.pool.query("SELECT * FROM users WHERE email LIKE $1", [
      `%@${org}`,
    ]);
    return rows.map((r) => this.rowToUser(r));
  }

  async getConversation(id: string): Promise<Conversation | null> {
    const { rows } = await this.pool.query("SELECT data FROM conversations WHERE id = $1", [id]);
    return rows.length ? (rows[0].data as Conversation) : null;
  }
  async saveConversation(conv: Conversation): Promise<void> {
    await this.pool.query(
      `INSERT INTO conversations (id, data, updated_at) VALUES ($1, $2, now())
       ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = now()`,
      [conv.id, conv]
    );
  }
  async listConversationsForUser(userId: string): Promise<Conversation[]> {
    const { rows } = await this.pool.query(
      "SELECT data FROM conversations WHERE data->'memberIds' ? $1",
      [userId]
    );
    return rows
      .map((r) => r.data as Conversation)
      .sort((a, b) => b.lastTs - a.lastTs);
  }
  async listChannelsByOrg(org: string): Promise<Conversation[]> {
    const { rows } = await this.pool.query(
      "SELECT data FROM conversations WHERE data->>'kind' = 'channel' AND data->>'org' = $1",
      [org]
    );
    return rows.map((r) => r.data as Conversation).sort((a, b) => a.name.localeCompare(b.name));
  }
  async getReads(userId: string): Promise<Record<string, number>> {
    const { rows } = await this.pool.query("SELECT data FROM conv_reads WHERE user_id = $1", [
      userId,
    ]);
    return rows.length ? (rows[0].data as Record<string, number>) : {};
  }
  async saveReads(userId: string, reads: Record<string, number>): Promise<void> {
    try {
      await this.pool.query(
        `INSERT INTO conv_reads (user_id, data, updated_at) VALUES ($1, $2, now())
         ON CONFLICT (user_id) DO UPDATE SET data = $2, updated_at = now()`,
        [userId, JSON.stringify(reads)]
      );
    } catch (err) {
      logger.error("postgres reads save failed", { userId, err: String(err) });
    }
  }
  async getMessages(convId: string): Promise<DirectMessage[]> {
    const { rows } = await this.pool.query("SELECT data FROM conv_messages WHERE conv_id = $1", [
      convId,
    ]);
    return rows.length ? (rows[0].data as DirectMessage[]) : [];
  }
  async saveMessages(convId: string, messages: DirectMessage[]): Promise<void> {
    try {
      await this.pool.query(
        `INSERT INTO conv_messages (conv_id, data, updated_at) VALUES ($1, $2, now())
         ON CONFLICT (conv_id) DO UPDATE SET data = $2, updated_at = now()`,
        [convId, JSON.stringify(messages)]
      );
    } catch (err) {
      logger.error("postgres dm save failed", { convId, err: String(err) });
    }
  }

  async getNotifications(userId: string): Promise<AppNotification[]> {
    const { rows } = await this.pool.query("SELECT data FROM notifications WHERE user_id = $1", [
      userId,
    ]);
    return rows.length ? (rows[0].data as AppNotification[]) : [];
  }
  async saveNotifications(userId: string, items: AppNotification[]): Promise<void> {
    try {
      await this.pool.query(
        `INSERT INTO notifications (user_id, data, updated_at) VALUES ($1, $2, now())
         ON CONFLICT (user_id) DO UPDATE SET data = $2, updated_at = now()`,
        [userId, JSON.stringify(items)]
      );
    } catch (err) {
      logger.error("postgres notification save failed", { userId, err: String(err) });
    }
  }

  async saveEvent(event: OrgEvent): Promise<void> {
    try {
      await this.pool.query(
        `INSERT INTO events (id, data, start_ts, end_ts, updated_at) VALUES ($1, $2, $3, $4, now())
         ON CONFLICT (id) DO UPDATE SET data = $2, start_ts = $3, end_ts = $4, updated_at = now()`,
        [event.id, event, event.startTs, event.startTs + event.durationMin * 60_000]
      );
    } catch (err) {
      logger.error("postgres event save failed", { eventId: event.id, err: String(err) });
    }
  }
  async getEvent(id: string): Promise<OrgEvent | null> {
    const { rows } = await this.pool.query("SELECT data FROM events WHERE id = $1", [id]);
    return rows.length ? (rows[0].data as OrgEvent) : null;
  }
  async deleteEvent(id: string): Promise<void> {
    await this.pool.query("DELETE FROM events WHERE id = $1", [id]);
  }
  async listEventsForUser(userId: string, fromTs: number, toTs: number): Promise<OrgEvent[]> {
    const { rows } = await this.pool.query(
      `SELECT data FROM events
       WHERE data->'participantIds' ? $1 AND end_ts >= $2 AND start_ts <= $3`,
      [userId, fromTs, toTs]
    );
    return rows.map((r) => r.data as OrgEvent).sort((a, b) => a.startTs - b.startTs);
  }
  async listEventsStartingBetween(fromTs: number, toTs: number): Promise<OrgEvent[]> {
    const { rows } = await this.pool.query(
      "SELECT data FROM events WHERE start_ts >= $1 AND start_ts <= $2",
      [fromTs, toTs]
    );
    return rows.map((r) => r.data as OrgEvent);
  }

  async saveReminder(reminder: Reminder): Promise<void> {
    try {
      await this.pool.query(
        `INSERT INTO reminders (id, user_id, data, remind_at, fired_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, now())
         ON CONFLICT (id) DO UPDATE SET data = $3, remind_at = $4, fired_at = $5, updated_at = now()`,
        [reminder.id, reminder.userId, reminder, reminder.remindAt, reminder.firedAt]
      );
    } catch (err) {
      logger.error("postgres reminder save failed", { reminderId: reminder.id, err: String(err) });
    }
  }
  async deleteReminder(id: string): Promise<void> {
    await this.pool.query("DELETE FROM reminders WHERE id = $1", [id]);
  }
  async listRemindersForUser(userId: string): Promise<Reminder[]> {
    const { rows } = await this.pool.query(
      "SELECT data FROM reminders WHERE user_id = $1 ORDER BY remind_at ASC",
      [userId]
    );
    return rows.map((r) => r.data as Reminder);
  }
  async listDueReminders(nowTs: number): Promise<Reminder[]> {
    const { rows } = await this.pool.query(
      "SELECT data FROM reminders WHERE fired_at IS NULL AND remind_at <= $1",
      [nowTs]
    );
    return rows.map((r) => r.data as Reminder);
  }

  async listAllBoards(): Promise<Board[]> {
    const { rows } = await this.pool.query("SELECT data FROM boards");
    // Prefer the hot cache copy — it may be newer than the last debounced write.
    return rows.map((r) => {
      const board = r.data as Board;
      return this.cache.get(board.id) ?? board;
    });
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

export async function createStore(databaseUrl?: string): Promise<BoardStore> {
  if (databaseUrl) {
    const store = new PostgresStore(databaseUrl);
    await store.init();
    logger.info("store: Postgres persistence enabled");
    return store;
  }
  logger.info("store: in-memory (set DATABASE_URL for persistence)");
  return new MemoryStore();
}
