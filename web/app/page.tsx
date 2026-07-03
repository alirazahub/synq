"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  orgOf,
  type BoardTemplate,
  type Conversation,
  type OrgEvent,
  type OrgPerson,
} from "@liveboard/shared";
import { SOCKET_URL } from "../lib/socket";
import { authHeaders } from "../lib/auth";
import { useAuth } from "../hooks/useAuth";
import { getIdentity, saveIdentity, USER_COLORS, type LocalUser } from "../lib/identity";
import { colorForId, initials } from "../lib/format";
import { AppHeader } from "../components/AppHeader";
import { ProfileCard } from "../components/ProfileCard";
import { SideRail } from "../components/SideRail";
import { NotificationBell } from "../components/NotificationBell";
import { ThemeToggle } from "../components/ThemeToggle";
import { ScheduleForm } from "../components/ScheduleForm";
import { IconSearch } from "../components/icons";
import { clockTime } from "../lib/format";
import {
  Bell,
  Calendar,
  CheckSquare,
  ClipboardList,
  Lock,
  MessageSquare,
  Target,
  Users,
  Video,
} from "lucide-react";

interface BoardSummary {
  id: string;
  name: string;
  role: string;
}

interface MyTask {
  boardId: string;
  boardName: string;
  cardId: string;
  title: string;
  columnTitle: string;
  priority: string;
  due: number | null;
  locked: boolean;
}

const TEMPLATES: { id: BoardTemplate; label: string; desc: string }[] = [
  { id: "kanban", label: "Kanban", desc: "To do · In progress · Done" },
  { id: "sprint", label: "Sprint", desc: "Backlog → Review → Done" },
  { id: "retro", label: "Retro", desc: "Went well · To improve · Actions" },
  { id: "blank", label: "Blank", desc: "One empty column" },
];

export default function HomePage() {
  const { account, loading, logout } = useAuth();

  if (loading) {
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

  if (!account) {
    return (
      <div className="home">
        <AppHeader account={null} loading={false} active="boards" onLogout={logout} />
        <Landing />
      </div>
    );
  }

  return (
    <div className="shell">
      <SideRail active="home" account={account} onLogout={logout} />
      <div className="shell-main">
        <Today name={account.name} email={account.email} selfId={account.id} />
      </div>
    </div>
  );
}

/* ─── Signed in: the Today dashboard ─────────────────────── */

function Today({ name, email, selfId }: { name: string; email: string; selfId: string }) {
  const [boards, setBoards] = useState<BoardSummary[] | null>(null);
  const [tasks, setTasks] = useState<MyTask[] | null>(null);
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [people, setPeople] = useState<OrgPerson[]>([]);
  const [events, setEvents] = useState<OrgEvent[]>([]);
  const [scheduling, setScheduling] = useState(false);
  const [profileFor, setProfileFor] = useState<string | null>(null);
  const [, forceTick] = useState(0);

  useEffect(() => {
    const opts = { headers: authHeaders() };
    fetch(`${SOCKET_URL}/api/boards`, opts)
      .then((r) => (r.ok ? r.json() : { boards: [] }))
      .then((d: { boards: BoardSummary[] }) => setBoards(d.boards))
      .catch(() => setBoards([]));
    fetch(`${SOCKET_URL}/api/me/tasks`, opts)
      .then((r) => (r.ok ? r.json() : { tasks: [] }))
      .then((d: { tasks: MyTask[] }) => setTasks(d.tasks))
      .catch(() => setTasks([]));
    fetch(`${SOCKET_URL}/api/conversations`, opts)
      .then((r) => (r.ok ? r.json() : { conversations: [] }))
      .then((d: { conversations: Conversation[] }) => setConvs(d.conversations))
      .catch(() => {});
    fetch(`${SOCKET_URL}/api/org/people`, opts)
      .then((r) => (r.ok ? r.json() : { people: [] }))
      .then((d: { people: OrgPerson[] }) => setPeople(d.people))
      .catch(() => {});
    fetch(`${SOCKET_URL}/api/events`, opts)
      .then((r) => (r.ok ? r.json() : { events: [] }))
      .then((d: { events: OrgEvent[] }) => setEvents(d.events))
      .catch(() => {});
    const tick = setInterval(() => forceTick((n) => n + 1), 60_000);
    return () => clearInterval(tick);
  }, []);

  const dueTasks = (tasks ?? []).filter((t) => t.due !== null);
  const threads = useMemo(() => {
    const dayAgo = Date.now() - 24 * 3600_000;
    return convs
      .filter((c) => c.lastPreview && c.lastTs > dayAgo)
      .sort((a, b) => b.lastTs - a.lastTs);
  }, [convs]);

  const now = Date.now();
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const endOfDay = startOfDay.getTime() + 86_400_000;
  const todayEvents = events.filter((e) => e.startTs >= startOfDay.getTime() && e.startTs < endOfDay);
  const nextMeeting =
    events.find((e) => e.startTs + e.durationMin * 60_000 >= now && e.startTs < now + 7 * 86_400_000) ??
    null;
  const upNextTask = tasks?.[0] ?? null;

  const dateTitle = new Date().toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
  });

  return (
    <>
      <header className="page-head">
        <div>
          <h1 className="page-title">{dateTitle}</h1>
          <p className="page-meta">
            {boards === null || tasks === null
              ? "Loading your workspace…"
              : [
                  `${todayEvents.length} meeting${todayEvents.length === 1 ? "" : "s"}`,
                  `${dueTasks.length} task${dueTasks.length === 1 ? "" : "s"} due`,
                  `${threads.length} thread${threads.length === 1 ? "" : "s"} waiting`,
                ].join(" · ")}
          </p>
        </div>
        <div className="page-head-right">
          <SearchEverything
            boards={boards ?? []}
            tasks={tasks ?? []}
            convs={convs}
            people={people}
            selfId={selfId}
            onPerson={setProfileFor}
          />
          <NotificationBell />
          <ThemeToggle />
        </div>
      </header>

      <main className="today with-schedule">
        <aside className="schedule">
          <div className="schedule-head">
            <h2>Schedule</h2>
            <button className="btn-secondary sm" onClick={() => setScheduling((v) => !v)}>
              + Meeting
            </button>
          </div>
          {scheduling && (
            <ScheduleForm
              selfId={selfId}
              onClose={() => setScheduling(false)}
              onCreated={(ev) => {
                setEvents((cur) => [...cur, ev].sort((a, b) => a.startTs - b.startTs));
                setScheduling(false);
              }}
            />
          )}
          {todayEvents.length === 0 && !scheduling && (
            <p className="muted-note">No meetings today. Schedule one, or enjoy the focus time.</p>
          )}
          <ul className="schedule-list">
            {todayEvents.map((e) => {
              const ended = e.startTs + e.durationMin * 60_000 < now;
              const live = !ended && e.startTs <= now;
              return (
                <li key={e.id} className={ended ? "sched-item done" : live ? "sched-item live" : "sched-item"}>
                  <span className="sched-time">{clockTime(e.startTs)}</span>
                  <div className="sched-body">
                    <strong>{e.title}</strong>
                    <span className="sched-meta">
                      {ended
                        ? "Ended"
                        : live
                          ? "Happening now"
                          : `In ${Math.max(1, Math.round((e.startTs - now) / 60_000))} min`}{" "}
                      · {e.durationMin} min · {e.participantIds.length}{" "}
                      {e.participantIds.length === 1 ? "person" : "people"}
                    </span>
                    {e.meetingCode && !ended && (
                      <Link className="btn-secondary sm" href={`/meet/${e.meetingCode}`}>
                        Join
                      </Link>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <Link className="muted-note schedule-more" href="/calendar">
            Open the full calendar →
          </Link>
        </aside>

        <div className="today-body">
        {nextMeeting ? (
          <div className="upnext">
            <div className="upnext-top">
              <span className="pill pill-accent">
                Up next · {clockTime(nextMeeting.startTs)}
              </span>
              {nextMeeting.meetingCode && (
                <Link className="btn-primary sm" href={`/meet/${nextMeeting.meetingCode}`}>
                  Join meeting
                </Link>
              )}
            </div>
            <h2 className="upnext-title">{nextMeeting.title}</h2>
            <div className="chip-row">
              <span className="chip"><Calendar size={12} /> {nextMeeting.durationMin} min</span>
              <span className="chip">
                <Users size={12} /> {Object.values(nextMeeting.participantNames).slice(0, 4).join(", ")}
              </span>
              {nextMeeting.conversationId && (
                <Link className="chip" href={`/messages?c=${nextMeeting.conversationId}`}>
                  # meeting chat
                </Link>
              )}
            </div>
          </div>
        ) : upNextTask ? (
          <Link className="upnext" href={`/board/${upNextTask.boardId}`}>
            <div className="upnext-top">
              <span className="pill pill-accent">
                {upNextTask.due !== null ? `Up next · ${dueChipText(upNextTask.due)}` : "Up next"}
              </span>
              <span className="btn-secondary sm">Open board</span>
            </div>
            <h2 className="upnext-title">{upNextTask.title}</h2>
            <div className="chip-row">
              <span className="chip"><ClipboardList size={12} /> {upNextTask.boardName}</span>
              <span className="chip">{upNextTask.columnTitle}</span>
              {upNextTask.priority !== "none" && (
                <span className={`badge prio-${upNextTask.priority}`}>{upNextTask.priority}</span>
              )}
              {upNextTask.locked && <span className="chip"><Lock size={12} /> locked to assignees</span>}
            </div>
          </Link>
        ) : (
          <div className="upnext idle">
            <div className="upnext-top">
              <span className="pill pill-accent">Welcome, {name.split(" ")[0]}</span>
            </div>
            <h2 className="upnext-title">Nothing scheduled or assigned yet</h2>
            <p className="muted-note">
              Create a board below, schedule a meeting on the left, or ask a teammate on{" "}
              <strong>@{orgOf(email)}</strong> to assign you a task.
            </p>
          </div>
        )}

        <div className="today-grid">
          <section className="panel">
            <h2><CheckSquare size={15} /> My tasks due</h2>
            {tasks === null ? (
              <p className="muted-note">Loading…</p>
            ) : tasks.length === 0 ? (
              <p className="muted-note">Tasks assigned to you appear here, due dates first.</p>
            ) : (
              <ul className="task-list">
                {tasks.slice(0, 8).map((t) => (
                  <li key={t.cardId}>
                    <Link href={`/board/${t.boardId}`}>
                      <span className="task-box" />
                      <span className="task-title">{t.title}</span>
                      {t.due !== null ? (
                        <span className={dueClass(t.due)}>{dueChipText(t.due)}</span>
                      ) : t.priority !== "none" ? (
                        <span className={`badge prio-${t.priority}`}>{t.priority}</span>
                      ) : (
                        <span className="recent-meta">{t.boardName}</span>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel">
            <h2><MessageSquare size={15} /> Needs your reply</h2>
            {threads.length === 0 ? (
              <p className="muted-note">
                Conversations with recent activity land here. <Link href="/messages">Open messages</Link>{" "}
                to start one.
              </p>
            ) : (
              <ul className="thread-list">
                {threads.slice(0, 6).map((c) => {
                  const title =
                    c.kind === "group"
                      ? `#${c.name}`
                      : c.memberNames[c.memberIds.find((id) => id !== selfId) ?? ""] ?? "DM";
                  const avatarId = c.kind === "group" ? c.id : c.memberIds.find((id) => id !== selfId) ?? c.id;
                  return (
                    <li key={c.id}>
                      <Link href={`/messages?c=${c.id}`}>
                        <span className="assignee-avatar" style={{ background: colorForId(avatarId) }}>
                          {initials(title.replace(/^#/, ""))}
                        </span>
                        <span className="thread-text">
                          <strong>{title}</strong>
                          <span>{c.lastPreview}</span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="panel">
            <h2>
              <ClipboardList size={15} /> My boards
              <Link className="panel-more" href="/boards">View all →</Link>
            </h2>
            {boards === null ? (
              <p className="muted-note">Loading…</p>
            ) : boards.length === 0 ? (
              <p className="muted-note">No boards yet — create one on the right.</p>
            ) : (
              <ul className="recent-list">
                {boards.slice(0, 6).map((b) => (
                  <li key={b.id}>
                    <Link href={`/board/${b.id}`}>
                      <span className="recent-name">{b.name}</span>
                      <span className={`role-badge role-${b.role}`}>{b.role}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <Link className="muted-note schedule-more" href="/boards">
              All boards →
            </Link>
            <JoinById />
          </section>

          <NewBoardPanel />
        </div>
        </div>
      </main>

      {profileFor && (
        <ProfileCard userId={profileFor} selfId={selfId} onClose={() => setProfileFor(null)} />
      )}
    </>
  );
}

function dueChipText(due: number): string {
  const d = new Date(due);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayMs = 24 * 3600_000;
  if (due < startOfToday) return `Overdue · ${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
  if (due < startOfToday + dayMs) return "Due today";
  if (due < startOfToday + 2 * dayMs) return "Tomorrow";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function dueClass(due: number): string {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (due < startOfToday) return "badge due-over";
  if (due < startOfToday + 24 * 3600_000) return "badge due-today";
  return "badge due-later";
}

function JoinById() {
  const router = useRouter();
  const [joinId, setJoinId] = useState("");
  function joinBoard(e: FormEvent) {
    e.preventDefault();
    const id = joinId.trim().replace(/[^a-zA-Z0-9_-]/g, "");
    if (id) router.push(`/board/${id}`);
  }
  return (
    <form onSubmit={joinBoard} className="row" style={{ marginTop: 12 }}>
      <input
        value={joinId}
        onChange={(e) => setJoinId(e.target.value)}
        placeholder="Join by ID, e.g. demo"
        aria-label="Board ID"
      />
      <button className="btn-secondary">Join</button>
    </form>
  );
}

function NewBoardPanel() {
  const router = useRouter();
  const [boardName, setBoardName] = useState("");
  const [template, setTemplate] = useState<BoardTemplate>("kanban");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function createBoard(e: FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const res = await fetch(`${SOCKET_URL}/api/boards`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({
          ...(boardName.trim() ? { name: boardName.trim() } : {}),
          template,
        }),
      });
      if (!res.ok) throw new Error(`Server responded ${res.status}`);
      const { id } = (await res.json()) as { id: string };
      router.push(`/board/${id}`);
    } catch {
      setError("Could not reach the server — is it running on " + SOCKET_URL + "?");
      setCreating(false);
    }
  }

  return (
    <section className="panel">
      <h2>＋ New board</h2>
      <form onSubmit={createBoard} className="stack">
        <input
          value={boardName}
          onChange={(e) => setBoardName(e.target.value)}
          placeholder="Board name (optional)"
          maxLength={80}
          aria-label="Board name"
        />
        <div className="template-grid">
          {TEMPLATES.map((t) => (
            <button
              key={t.id}
              type="button"
              className={template === t.id ? "template-card active" : "template-card"}
              onClick={() => setTemplate(t.id)}
            >
              <strong>{t.label}</strong>
              <span>{t.desc}</span>
            </button>
          ))}
        </div>
        <button className="btn-primary" disabled={creating}>
          {creating ? "Creating…" : "Create board"}
        </button>
      </form>
      {error && <p className="form-error">{error}</p>}
    </section>
  );
}

/* ─── Search everything ──────────────────────────────────── */

type SearchHit = { kind: string; label: string; sub: string; href: string; personId?: string };

function SearchEverything({
  boards,
  tasks,
  convs,
  people,
  selfId,
  onPerson,
}: {
  boards: BoardSummary[];
  tasks: MyTask[];
  convs: Conversation[];
  people: OrgPerson[];
  selfId: string;
  onPerson: (userId: string) => void;
}) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", onClick);
    return () => window.removeEventListener("mousedown", onClick);
  }, [open]);

  const hits = useMemo<SearchHit[]>(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return [];
    const out: SearchHit[] = [];
    for (const b of boards) {
      if (b.name.toLowerCase().includes(needle))
        out.push({ kind: "Board", label: b.name, sub: b.role, href: `/board/${b.id}` });
    }
    for (const t of tasks) {
      if (t.title.toLowerCase().includes(needle))
        out.push({ kind: "Task", label: t.title, sub: t.boardName, href: `/board/${t.boardId}` });
    }
    for (const c of convs) {
      const title =
        c.kind === "group"
          ? `#${c.name}`
          : c.memberNames[c.memberIds.find((id) => id !== selfId) ?? ""] ?? "DM";
      if (title.toLowerCase().includes(needle))
        out.push({ kind: c.kind === "group" ? "Channel" : "DM", label: title, sub: c.lastPreview, href: `/messages?c=${c.id}` });
    }
    for (const p of people) {
      if (p.id !== selfId && (p.name.toLowerCase().includes(needle) || p.email.toLowerCase().includes(needle)))
        out.push({ kind: "Person", label: p.name, sub: p.title || p.email, href: "", personId: p.id });
    }
    return out.slice(0, 8);
  }, [q, boards, tasks, convs, people, selfId]);

  return (
    <div className="search-wrap" ref={ref}>
      <div className="search-box">
        <IconSearch width={15} height={15} />
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          placeholder="Search everything"
          aria-label="Search everything"
        />
      </div>
      {open && q.trim() && (
        <div className="search-menu">
          {hits.length === 0 ? (
            <p className="muted-note" style={{ padding: "8px 12px" }}>
              No matches for “{q.trim()}”
            </p>
          ) : (
            hits.map((h, i) =>
              h.personId ? (
                <button
                  key={i}
                  className="search-hit"
                  onClick={() => {
                    onPerson(h.personId!);
                    setOpen(false);
                  }}
                >
                  <span className="search-hit-text">
                    <strong>{h.label}</strong>
                    {h.sub && <span>{h.sub}</span>}
                  </span>
                  <span className="search-hit-kind">{h.kind}</span>
                </button>
              ) : (
                <Link key={i} href={h.href} className="search-hit">
                  <span className="search-hit-text">
                    <strong>{h.label}</strong>
                    {h.sub && <span>{h.sub}</span>}
                  </span>
                  <span className="search-hit-kind">{h.kind}</span>
                </Link>
              )
            )
          )}
        </div>
      )}
    </div>
  );
}

/* ─── Signed out: the landing page ───────────────────────── */

const FEATURES = [
  {
    icon: <ClipboardList size={22} />,
    title: "Real-time kanban",
    desc: "Boards with drag & drop, checklists, WIP limits, priorities, due dates and undo/redo — synced live to everyone.",
  },
  {
    icon: <Target size={22} />,
    title: "Task ownership",
    desc: "Assign work, lock cards to their assignees, filter to “my tasks” and watch workload per person.",
  },
  {
    icon: <MessageSquare size={22} />,
    title: "Org messaging",
    desc: "Everyone on your email domain is your organization: DMs, group chats, emoji reactions and file sharing.",
  },
  {
    icon: <Video size={22} />,
    title: "Built-in meetings",
    desc: "Instant or scheduled video meetings with join codes — no plugins, no external tools.",
  },
  {
    icon: <Bell size={22} />,
    title: "Live notifications",
    desc: "Invites, new chats and calls reach you instantly, on whatever page you're on.",
  },
  {
    icon: <Lock size={22} />,
    title: "Roles & invites",
    desc: "Owner, editor and viewer roles enforced server-side, with invite links and in-org email invites.",
  },
];

function Landing() {
  const [user, setUser] = useState<LocalUser | null>(null);
  useEffect(() => setUser(getIdentity()), []);

  function updateName(name: string) {
    if (!user) return;
    const next = { ...user, name: name.slice(0, 40) };
    setUser(next);
    if (next.name.trim()) saveIdentity(next);
  }
  function updateColor(color: string) {
    if (!user) return;
    const next = { ...user, color };
    setUser(next);
    saveIdentity(next);
  }

  return (
    <main className="home-main">
      <section className="hero">
        <h1>
          Your team's work, chat and calls — <span className="accent">in one place</span>
        </h1>
        <p className="hero-sub">
          Synq combines real-time kanban boards, organization-wide messaging and built-in
          video calls. Everything syncs instantly across every connected teammate.
        </p>
        <div className="hero-ctas">
          <Link className="btn-primary" href="/login?mode=register">
            Get started — it's free
          </Link>
          <Link className="btn-secondary" href="/board/demo">
            Try the live demo
          </Link>
        </div>
        <p className="muted-note">No install. Sign up with your work email — your domain is your team.</p>
      </section>

      <section className="feature-grid">
        {FEATURES.map((f) => (
          <div key={f.title} className="feature-card">
            <span className="feature-icon">{f.icon}</span>
            <h3>{f.title}</h3>
            <p>{f.desc}</p>
          </div>
        ))}
      </section>

      <section className="how-strip">
        <div className="how-step">
          <span className="how-num">1</span>
          <div>
            <strong>Create an account</strong>
            <p>Your email domain (e.g. @gmail.com) automatically becomes your organization.</p>
          </div>
        </div>
        <div className="how-step">
          <span className="how-num">2</span>
          <div>
            <strong>Create a board & invite</strong>
            <p>Pick a template, invite teammates by email or link, assign roles.</p>
          </div>
        </div>
        <div className="how-step">
          <span className="how-num">3</span>
          <div>
            <strong>Plan, chat, call</strong>
            <p>Drag cards together in real time, message your org, jump on a video call.</p>
          </div>
        </div>
      </section>

      {user && (
        <section className="panel guest-panel">
          <h2>Joining a shared board as a guest?</h2>
          <p className="muted-note">
            Link-shared boards work without an account. This is how you'll appear:
          </p>
          <div className="row" style={{ marginTop: 10 }}>
            <div className="avatar avatar-lg" style={{ background: user.color }}>
              {user.name[0] || "?"}
            </div>
            <input
              value={user.name}
              onChange={(e) => updateName(e.target.value)}
              aria-label="Guest display name"
            />
          </div>
          <div className="swatches" style={{ marginTop: 10 }}>
            {USER_COLORS.map((c) => (
              <button
                key={c}
                className={user.color === c ? "swatch active" : "swatch"}
                style={{ background: c }}
                onClick={() => updateColor(c)}
                aria-label={`Use color ${c}`}
              />
            ))}
          </div>
        </section>
      )}

      <p className="hint">open the demo in two tabs — every drag, edit, message and cursor syncs live</p>
    </main>
  );
}
