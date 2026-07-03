"use client";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import {
  AlarmClock,
  AtSign,
  Calendar,
  CalendarClock,
  CheckCheck,
  ClipboardList,
  Inbox,
  MessageSquare,
  MessagesSquare,
  SmilePlus,
  Sparkles,
  Timer,
  Users,
  Video,
} from "lucide-react";
import type { AppNotification } from "@liveboard/shared";
import { useAuth } from "../../hooks/useAuth";
import { useNotifications } from "../../hooks/useNotifications";
import { SideRail } from "../../components/SideRail";
import { NotificationBell } from "../../components/NotificationBell";
import { ThemeToggle } from "../../components/ThemeToggle";
import { timeAgo } from "../../lib/format";

type NType = AppNotification["type"];

const TYPE_ICON: Record<NType, ReactNode> = {
  "board.invite": <ClipboardList size={15} />,
  "chat.group": <Users size={15} />,
  "chat.message": <MessageSquare size={15} />,
  "chat.mention": <AtSign size={15} />,
  "chat.reply": <MessagesSquare size={15} />,
  "chat.reaction": <SmilePlus size={15} />,
  "call.started": <Video size={15} />,
  "event.invite": <Calendar size={15} />,
  reminder: <AlarmClock size={15} />,
  "event.reminder": <CalendarClock size={15} />,
  "task.due": <Timer size={15} />,
};

/** Tinted badge per notification family — keeps the list scannable. */
const TYPE_TONE: Record<NType, string> = {
  "chat.mention": "tone-indigo",
  "chat.reply": "tone-indigo",
  "chat.message": "tone-blue",
  "chat.group": "tone-blue",
  "chat.reaction": "tone-pink",
  "call.started": "tone-green",
  "event.invite": "tone-green",
  "event.reminder": "tone-green",
  reminder: "tone-amber",
  "task.due": "tone-rose",
  "board.invite": "tone-violet",
};

const TYPE_ACTION: Record<NType, string> = {
  "board.invite": "Review",
  "chat.group": "Open",
  "chat.message": "Reply",
  "chat.mention": "Reply",
  "chat.reply": "Reply",
  "chat.reaction": "View",
  "call.started": "Join",
  "event.invite": "Respond",
  reminder: "View",
  "event.reminder": "Join",
  "task.due": "Open task",
};

const FILTERS: { id: string; label: string; types: NType[] | null }[] = [
  { id: "all", label: "All", types: null },
  { id: "mentions", label: "Mentions", types: ["chat.mention", "chat.reply"] },
  { id: "messages", label: "Messages", types: ["chat.message", "chat.group", "chat.reaction"] },
  { id: "meetings", label: "Meetings", types: ["event.invite", "event.reminder", "call.started"] },
  { id: "reminders", label: "Reminders", types: ["reminder"] },
  { id: "tasks", label: "Tasks", types: ["task.due"] },
  { id: "boards", label: "Boards", types: ["board.invite"] },
];

export default function InboxPage() {
  const { account, loading, logout } = useAuth();
  const { items, unread, markAllRead } = useNotifications();
  const [filter, setFilter] = useState("all");

  const activeTypes = FILTERS.find((f) => f.id === filter)?.types ?? null;
  const filtered = useMemo(
    () => (activeTypes ? items.filter((n) => activeTypes.includes(n.type)) : items),
    [items, activeTypes]
  );
  const fresh = useMemo(() => filtered.filter((n) => !n.read), [filtered]);
  const earlier = useMemo(() => filtered.filter((n) => n.read), [filtered]);

  /** Unread count per filter, for the little tab badges. */
  const counts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const f of FILTERS) {
      map[f.id] = items.filter((n) => !n.read && (!f.types || f.types.includes(n.type))).length;
    }
    return map;
  }, [items]);

  if (!loading && !account) {
    if (typeof window !== "undefined") window.location.href = "/login?next=/inbox";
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

  return (
    <div className="shell">
      <SideRail active="inbox" account={account} onLogout={logout} />
      <div className="shell-main">
        <header className="page-head">
          <div>
            <h1 className="page-title">Inbox</h1>
            <p className="page-meta">
              {unread === 0
                ? "You're all caught up"
                : `${unread} update${unread === 1 ? "" : "s"} waiting for you`}
            </p>
          </div>
          <div className="page-head-right">
            {unread > 0 && (
              <button className="btn-secondary sm" onClick={markAllRead}>
                <CheckCheck size={14} /> Mark all read
              </button>
            )}
            <NotificationBell />
            <ThemeToggle />
          </div>
        </header>

        <main className="inbox">
          <div className="inbox-filters" role="tablist" aria-label="Filter notifications">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                className={`inbox-filter${filter === f.id ? " on" : ""}`}
                onClick={() => setFilter(f.id)}
                role="tab"
                aria-selected={filter === f.id}
              >
                {f.label}
                {counts[f.id]! > 0 && <span className="inbox-filter-count">{counts[f.id]}</span>}
              </button>
            ))}
          </div>

          {filtered.length === 0 ? (
            <div className="inbox-empty">
              <span className="inbox-empty-icon">
                {filter === "all" ? <Sparkles size={26} /> : <Inbox size={26} />}
              </span>
              <h2>{filter === "all" ? "You're all caught up" : "Nothing here"}</h2>
              <p className="muted-note">
                {filter === "all"
                  ? "Mentions, invites, reminders and meeting alerts will land here the moment they happen."
                  : `No ${FILTERS.find((f) => f.id === filter)?.label.toLowerCase()} notifications right now.`}
              </p>
            </div>
          ) : (
            <>
              {fresh.length > 0 && (
                <section className="inbox-section">
                  <div className="inbox-heading">
                    <h2>New</h2>
                    <span className="inbox-heading-count">{fresh.length}</span>
                  </div>
                  <div className="inbox-card">
                    {fresh.map((n) => (
                      <InboxRow key={n.id} n={n} />
                    ))}
                  </div>
                </section>
              )}
              {earlier.length > 0 && (
                <section className="inbox-section">
                  <div className="inbox-heading">
                    <h2>Earlier</h2>
                  </div>
                  <div className="inbox-card muted">
                    {earlier.map((n) => (
                      <InboxRow key={n.id} n={n} />
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}

function InboxRow({ n }: { n: AppNotification }) {
  return (
    <Link href={n.link} className={`inbox-row${n.read ? "" : " unread"}`}>
      <span className={`inbox-badge ${TYPE_TONE[n.type]}`}>{TYPE_ICON[n.type]}</span>
      <span className="inbox-text">
        <span className="inbox-title">{n.title}</span>
        {n.body && <span className="inbox-body">{n.body}</span>}
      </span>
      <span className="inbox-side">
        <span className="inbox-time">{timeAgo(n.ts)}</span>
        <span className="inbox-cta">{TYPE_ACTION[n.type]} →</span>
      </span>
      {!n.read && <span className="inbox-dot" aria-label="Unread" />}
    </Link>
  );
}
