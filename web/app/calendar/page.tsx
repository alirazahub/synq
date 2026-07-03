"use client";
import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  AlarmClock,
  Calendar as CalendarIcon,
  CheckSquare,
  Clock,
  ExternalLink,
  Trash2,
  Users,
  Video,
  X,
} from "lucide-react";
import type { OrgEvent, Reminder } from "@liveboard/shared";
import { SOCKET_URL } from "../../lib/socket";
import { authHeaders } from "../../lib/auth";
import { useAuth } from "../../hooks/useAuth";
import { SideRail } from "../../components/SideRail";
import { NotificationBell } from "../../components/NotificationBell";
import { ThemeToggle } from "../../components/ThemeToggle";
import { ScheduleForm } from "../../components/ScheduleForm";
import { clockTime } from "../../lib/format";

interface MyTask {
  boardId: string;
  boardName: string;
  cardId: string;
  title: string;
  due: number | null;
}

interface BoardSummary {
  id: string;
  name: string;
  role: string;
}

const DAY_MS = 86_400_000;
const START_HOUR = 8;
const END_HOUR = 19;
const HOUR_PX = 52;

function startOfWeek(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  const day = (d.getDay() + 6) % 7; // Monday = 0
  return d.getTime() - day * DAY_MS;
}

function toDateInput(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function toTimeInput(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function dayLabel(ts: number): string {
  return new Date(ts).toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

/* ── Modal machinery ─────────────────────────────────────── */

type CalModal =
  | { kind: "chooser"; ts: number }
  | { kind: "meeting"; ts?: number }
  | { kind: "reminder"; ts?: number }
  | { kind: "task"; ts?: number }
  | { kind: "event-details"; event: OrgEvent }
  | { kind: "task-details"; task: MyTask }
  | { kind: "reminder-details"; reminder: Reminder };

function ModalShell(props: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  return (
    <div className="modal-backdrop" onClick={props.onClose}>
      <div className="modal cal-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <span className="modal-title">{props.title}</span>
          <button className="icon-btn" onClick={props.onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>
        {props.children}
      </div>
    </div>
  );
}

/* ── Create: reminder ────────────────────────────────────── */

function ReminderForm(props: { defaultTs?: number; onCreated: (r: Reminder) => void }) {
  const base = props.defaultTs ?? (() => {
    const d = new Date();
    d.setHours(d.getHours() + 1, 0, 0, 0);
    return d.getTime();
  })();
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(toDateInput(base));
  const [time, setTime] = useState(toTimeInput(base));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const remindAt = new Date(`${date}T${time}`).getTime();
    if (!title.trim()) return setError("What should I remind you about?");
    if (!Number.isFinite(remindAt) || remindAt < Date.now()) return setError("Pick a time in the future");
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`${SOCKET_URL}/api/reminders`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ title: title.trim(), remindAt }),
      });
      const data = (await res.json()) as { reminder?: Reminder; error?: string };
      if (!res.ok || !data.reminder) throw new Error(data.error ?? "Could not save the reminder");
      props.onCreated(data.reminder);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the reminder");
      setBusy(false);
    }
  }

  return (
    <form className="cal-modal-form" onSubmit={submit}>
      <input
        autoFocus
        placeholder="Remind me to…"
        value={title}
        maxLength={120}
        onChange={(e) => setTitle(e.target.value)}
      />
      <div className="row">
        <input type="date" value={date} min={toDateInput(Date.now())} onChange={(e) => setDate(e.target.value)} />
        <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
      </div>
      {error && <p className="form-error">{error}</p>}
      <div className="row">
        <button className="btn-primary sm" disabled={busy}>
          {busy ? "Saving…" : "Set reminder"}
        </button>
      </div>
    </form>
  );
}

/* ── Create: task ────────────────────────────────────────── */

function TaskForm(props: {
  boards: BoardSummary[];
  defaultTs?: number;
  onCreated: (t: MyTask) => void;
}) {
  const base = props.defaultTs ?? Date.now() + 3_600_000;
  const [title, setTitle] = useState("");
  const [boardId, setBoardId] = useState(props.boards[0]?.id ?? "");
  const [date, setDate] = useState(toDateInput(base));
  const [time, setTime] = useState(toTimeInput(base));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return setError("Give the task a title");
    if (!boardId) return setError("Pick a board");
    const dueDate = new Date(`${date}T${time}`).getTime();
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`${SOCKET_URL}/api/boards/${boardId}/cards`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({
          title: title.trim(),
          assignSelf: true,
          dueDate: Number.isFinite(dueDate) ? dueDate : undefined,
        }),
      });
      const data = (await res.json()) as {
        cardId?: string;
        boardId?: string;
        boardName?: string;
        error?: string;
      };
      if (!res.ok || !data.cardId) throw new Error(data.error ?? "Could not create the task");
      props.onCreated({
        boardId: data.boardId!,
        boardName: data.boardName!,
        cardId: data.cardId,
        title: title.trim(),
        due: Number.isFinite(dueDate) ? dueDate : null,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the task");
      setBusy(false);
    }
  }

  if (!props.boards.length)
    return <p className="muted-note">You need editor access on at least one board to add tasks.</p>;

  return (
    <form className="cal-modal-form" onSubmit={submit}>
      <input
        autoFocus
        placeholder="Task title…"
        value={title}
        maxLength={140}
        onChange={(e) => setTitle(e.target.value)}
      />
      <select value={boardId} onChange={(e) => setBoardId(e.target.value)} aria-label="Board">
        {props.boards.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </select>
      <div className="row">
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
      </div>
      <p className="muted-note">Lands in the first column, assigned to you, due at the time above.</p>
      {error && <p className="form-error">{error}</p>}
      <div className="row">
        <button className="btn-primary sm" disabled={busy}>
          {busy ? "Creating…" : "Add task"}
        </button>
      </div>
    </form>
  );
}

/* ── Details row helper ──────────────────────────────────── */

function DetailRow(props: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="detail-row">
      <span className="detail-icon">{props.icon}</span>
      <span className="detail-text">{props.children}</span>
    </div>
  );
}

/* ── Page ────────────────────────────────────────────────── */

export default function CalendarPage() {
  const { account, loading, logout } = useAuth();
  const [events, setEvents] = useState<OrgEvent[]>([]);
  const [tasks, setTasks] = useState<MyTask[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const [weekStart, setWeekStart] = useState(() => startOfWeek(Date.now()));
  const [modal, setModal] = useState<CalModal | null>(null);

  useEffect(() => {
    if (!account) return;
    const opts = { headers: authHeaders() };
    fetch(`${SOCKET_URL}/api/events`, opts)
      .then((r) => (r.ok ? r.json() : { events: [] }))
      .then((d: { events: OrgEvent[] }) => setEvents(d.events))
      .catch(() => {});
    fetch(`${SOCKET_URL}/api/me/tasks`, opts)
      .then((r) => (r.ok ? r.json() : { tasks: [] }))
      .then((d: { tasks: MyTask[] }) => setTasks(d.tasks.filter((t) => t.due !== null)))
      .catch(() => {});
    fetch(`${SOCKET_URL}/api/reminders`, opts)
      .then((r) => (r.ok ? r.json() : { reminders: [] }))
      .then((d: { reminders: Reminder[] }) => setReminders(d.reminders))
      .catch(() => {});
    fetch(`${SOCKET_URL}/api/boards`, opts)
      .then((r) => (r.ok ? r.json() : { boards: [] }))
      .then((d: { boards: BoardSummary[] }) =>
        setBoards(d.boards.filter((b) => b.role === "owner" || b.role === "editor"))
      )
      .catch(() => {});
  }, [account]);

  function deleteReminder(id: string) {
    setReminders((cur) => cur.filter((r) => r.id !== id));
    setModal(null);
    fetch(`${SOCKET_URL}/api/reminders/${id}`, { method: "DELETE", headers: authHeaders() }).catch(
      () => {}
    );
  }

  function cancelEvent(id: string) {
    setEvents((cur) => cur.filter((e) => e.id !== id));
    setModal(null);
    fetch(`${SOCKET_URL}/api/events/${id}`, { method: "DELETE", headers: authHeaders() }).catch(
      () => {}
    );
  }

  const days = useMemo(
    () => Array.from({ length: 7 }, (_, i) => weekStart + i * DAY_MS),
    [weekStart]
  );

  const rangeLabel = useMemo(() => {
    const a = new Date(weekStart);
    const b = new Date(weekStart + 6 * DAY_MS);
    const fmt = (d: Date) => d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    return `${fmt(a)} – ${fmt(b)}`;
  }, [weekStart]);

  if (!loading && !account) {
    if (typeof window !== "undefined") window.location.href = "/login?next=/calendar";
    return null;
  }
  if (loading || !account) {
    return (
      <div className="home">
        <main className="home-main">
          <div className="board-loading">
            <div className="spinner" />
          </div>
        </main>
      </div>
    );
  }

  const todayStart = new Date(new Date().setHours(0, 0, 0, 0)).getTime();

  return (
    <div className="shell">
      <SideRail active="calendar" account={account} onLogout={logout} />
      <div className="shell-main">
        <header className="page-head">
          <div className="cal-nav">
            <h1 className="page-title">{rangeLabel}</h1>
            <button className="icon-btn" onClick={() => setWeekStart((w) => w - 7 * DAY_MS)} aria-label="Previous week">
              ‹
            </button>
            <button className="icon-btn" onClick={() => setWeekStart(startOfWeek(Date.now()))} aria-label="This week">
              Today
            </button>
            <button className="icon-btn" onClick={() => setWeekStart((w) => w + 7 * DAY_MS)} aria-label="Next week">
              ›
            </button>
          </div>
          <div className="page-head-right">
            <span className="cal-legend">
              <span className="legend-dot meeting" /> Meetings
              <span className="legend-dot task" /> Tasks due
              <span className="legend-dot reminder" /> Reminders
            </span>
            <button className="btn-secondary sm" onClick={() => setModal({ kind: "reminder" })}>
              + Reminder
            </button>
            <button className="btn-primary sm" onClick={() => setModal({ kind: "meeting" })}>
              + Meeting
            </button>
            <NotificationBell />
            <ThemeToggle />
          </div>
        </header>

        <main className="calendar">
          <div className="cal-grid">
            <div className="cal-gutter">
              <div className="cal-day-head" />
              <div className="cal-allday-gutter">due</div>
              {Array.from({ length: END_HOUR - START_HOUR }, (_, i) => (
                <div key={i} className="cal-hour" style={{ height: HOUR_PX }}>
                  {((START_HOUR + i + 11) % 12) + 1}
                  {START_HOUR + i < 12 ? "am" : "pm"}
                </div>
              ))}
            </div>

            {days.map((dayTs) => {
              const isToday = dayTs === todayStart;
              const dayEvents = events.filter(
                (e) => e.startTs >= dayTs && e.startTs < dayTs + DAY_MS
              );
              const dayTasks = tasks.filter(
                (t) => t.due !== null && t.due >= dayTs && t.due < dayTs + DAY_MS
              );
              const dayReminders = reminders.filter(
                (r) => r.remindAt >= dayTs && r.remindAt < dayTs + DAY_MS
              );
              return (
                <div key={dayTs} className={isToday ? "cal-day today" : "cal-day"}>
                  <div className="cal-day-head">
                    {new Date(dayTs).toLocaleDateString(undefined, {
                      weekday: "short",
                      day: "numeric",
                    })}
                  </div>
                  <div className="cal-allday">
                    {dayTasks.map((t) => (
                      <button
                        key={t.cardId}
                        className="cal-due-chip"
                        onClick={() => setModal({ kind: "task-details", task: t })}
                        title={`${t.title} — ${t.boardName}`}
                      >
                        {t.title}
                      </button>
                    ))}
                  </div>
                  <div
                    className="cal-slots"
                    style={{ height: (END_HOUR - START_HOUR) * HOUR_PX }}
                  >
                    {Array.from({ length: END_HOUR - START_HOUR }, (_, i) => (
                      <div
                        key={i}
                        className="cal-slot clickable"
                        style={{ top: i * HOUR_PX }}
                        onClick={() =>
                          setModal({ kind: "chooser", ts: dayTs + (START_HOUR + i) * 3_600_000 })
                        }
                      />
                    ))}
                    {dayEvents.map((e) => {
                      const startMin =
                        (new Date(e.startTs).getHours() - START_HOUR) * 60 +
                        new Date(e.startTs).getMinutes();
                      const top = Math.max(0, (startMin / 60) * HOUR_PX);
                      const height = Math.max(26, (e.durationMin / 60) * HOUR_PX - 2);
                      return (
                        <button
                          key={e.id}
                          className="cal-event"
                          style={{ top, height }}
                          onClick={() => setModal({ kind: "event-details", event: e })}
                          title={`${e.title} — ${Object.values(e.participantNames).join(", ")}`}
                        >
                          <strong>{e.title}</strong>
                          <span>
                            {clockTime(e.startTs)} · {e.durationMin} min
                          </span>
                        </button>
                      );
                    })}
                    {dayReminders.map((r) => {
                      const startMin =
                        (new Date(r.remindAt).getHours() - START_HOUR) * 60 +
                        new Date(r.remindAt).getMinutes();
                      const top = Math.max(0, (startMin / 60) * HOUR_PX);
                      return (
                        <button
                          key={r.id}
                          className={r.firedAt ? "cal-reminder fired" : "cal-reminder"}
                          style={{ top }}
                          onClick={() => setModal({ kind: "reminder-details", reminder: r })}
                          title={`${r.title} — ${clockTime(r.remindAt)}`}
                        >
                          <AlarmClock size={11} />
                          <span className="cal-reminder-title">{r.title}</span>
                          <span className="cal-reminder-time">{clockTime(r.remindAt)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </main>
      </div>

      {/* ── Modals ── */}
      {modal?.kind === "chooser" && (
        <ModalShell
          title={`Add on ${dayLabel(modal.ts)} · ${clockTime(modal.ts)}`}
          onClose={() => setModal(null)}
        >
          <div className="chooser-grid">
            <button className="chooser-btn" onClick={() => setModal({ kind: "task", ts: modal.ts })}>
              <CheckSquare size={18} />
              <strong>Task</strong>
              <span>On one of your boards, due at this time</span>
            </button>
            <button className="chooser-btn" onClick={() => setModal({ kind: "reminder", ts: modal.ts })}>
              <AlarmClock size={18} />
              <strong>Reminder</strong>
              <span>A personal nudge at this time</span>
            </button>
            <button className="chooser-btn" onClick={() => setModal({ kind: "meeting", ts: modal.ts })}>
              <Video size={18} />
              <strong>Meeting</strong>
              <span>Invite people, get a room link</span>
            </button>
          </div>
        </ModalShell>
      )}

      {modal?.kind === "meeting" && (
        <ModalShell title="Schedule a meeting" onClose={() => setModal(null)}>
          <ScheduleForm
            selfId={account.id}
            defaultStart={modal.ts}
            onClose={() => setModal(null)}
            onCreated={(ev) => {
              setEvents((cur) => [...cur, ev]);
              setModal(null);
            }}
          />
        </ModalShell>
      )}

      {modal?.kind === "reminder" && (
        <ModalShell title="Set a reminder" onClose={() => setModal(null)}>
          <ReminderForm
            defaultTs={modal.ts}
            onCreated={(r) => {
              setReminders((cur) => [...cur, r].sort((a, b) => a.remindAt - b.remindAt));
              setModal(null);
            }}
          />
        </ModalShell>
      )}

      {modal?.kind === "task" && (
        <ModalShell title="Add a task" onClose={() => setModal(null)}>
          <TaskForm
            boards={boards}
            defaultTs={modal.ts}
            onCreated={(t) => {
              setTasks((cur) => [...cur, t]);
              setModal(null);
            }}
          />
        </ModalShell>
      )}

      {modal?.kind === "event-details" && (
        <ModalShell title={modal.event.title} onClose={() => setModal(null)}>
          <div className="cal-details">
            <DetailRow icon={<CalendarIcon size={15} />}>{dayLabel(modal.event.startTs)}</DetailRow>
            <DetailRow icon={<Clock size={15} />}>
              {clockTime(modal.event.startTs)} · {modal.event.durationMin} min
            </DetailRow>
            <DetailRow icon={<Users size={15} />}>
              {Object.values(modal.event.participantNames).join(", ") || "Just you"}
            </DetailRow>
            <DetailRow icon={<Video size={15} />}>
              Organized by {modal.event.createdByName}
            </DetailRow>
            <div className="row cal-details-actions">
              {modal.event.meetingCode && (
                <Link href={`/meet/${modal.event.meetingCode}`} className="btn-primary sm">
                  <Video size={14} /> Join meeting
                </Link>
              )}
              {!modal.event.meetingCode && modal.event.conversationId && (
                <Link href={`/messages?c=${modal.event.conversationId}`} className="btn-primary sm">
                  Open chat
                </Link>
              )}
              {modal.event.createdBy === account.id && (
                <button className="btn-secondary sm danger" onClick={() => cancelEvent(modal.event.id)}>
                  <Trash2 size={14} /> Cancel meeting
                </button>
              )}
            </div>
          </div>
        </ModalShell>
      )}

      {modal?.kind === "task-details" && (
        <ModalShell title={modal.task.title} onClose={() => setModal(null)}>
          <div className="cal-details">
            <DetailRow icon={<CheckSquare size={15} />}>
              On <strong>{modal.task.boardName}</strong>
            </DetailRow>
            {modal.task.due !== null && (
              <DetailRow icon={<Clock size={15} />}>
                Due {dayLabel(modal.task.due)} · {clockTime(modal.task.due)}
                {modal.task.due < Date.now() && <span className="overdue-tag"> overdue</span>}
              </DetailRow>
            )}
            <div className="row cal-details-actions">
              <Link href={`/board/${modal.task.boardId}`} className="btn-primary sm">
                <ExternalLink size={14} /> Open board
              </Link>
            </div>
          </div>
        </ModalShell>
      )}

      {modal?.kind === "reminder-details" && (
        <ModalShell title={modal.reminder.title} onClose={() => setModal(null)}>
          <div className="cal-details">
            <DetailRow icon={<AlarmClock size={15} />}>
              {dayLabel(modal.reminder.remindAt)} · {clockTime(modal.reminder.remindAt)}
            </DetailRow>
            <DetailRow icon={<Clock size={15} />}>
              {modal.reminder.firedAt
                ? "Already fired — you were notified"
                : "Will notify you at the time above"}
            </DetailRow>
            <div className="row cal-details-actions">
              <button
                className="btn-secondary sm danger"
                onClick={() => deleteReminder(modal.reminder.id)}
              >
                <Trash2 size={14} /> Delete reminder
              </button>
            </div>
          </div>
        </ModalShell>
      )}
    </div>
  );
}
