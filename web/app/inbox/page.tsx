"use client";
import Link from "next/link";
import { useMemo, type ReactNode } from "react";
import {
  AlarmClock,
  AtSign,
  Calendar,
  CalendarClock,
  ClipboardList,
  Inbox,
  MessageSquare,
  MessagesSquare,
  SmilePlus,
  Timer,
  Users,
  Video,
} from "lucide-react";
import type { AppNotification } from "@liveboard/shared";
import { useAuth } from "../../hooks/useAuth";
import { useNotifications } from "../../hooks/useNotifications";
import { SideRail } from "../../components/SideRail";
import { ThemeToggle } from "../../components/ThemeToggle";
import { timeAgo } from "../../lib/format";

/** Notification types that ask something of you, vs. pure FYI. */
const NEEDS_YOU: AppNotification["type"][] = [
  "board.invite",
  "chat.group",
  "chat.mention",
  "chat.reply",
  "call.started",
  "event.invite",
  "reminder",
  "event.reminder",
  "task.due",
];

const TYPE_ICON: Record<AppNotification["type"], ReactNode> = {
  "board.invite": <ClipboardList size={16} />,
  "chat.group": <Users size={16} />,
  "chat.message": <MessageSquare size={16} />,
  "chat.mention": <AtSign size={16} />,
  "chat.reply": <MessagesSquare size={16} />,
  "chat.reaction": <SmilePlus size={16} />,
  "call.started": <Video size={16} />,
  "event.invite": <Calendar size={16} />,
  reminder: <AlarmClock size={16} />,
  "event.reminder": <CalendarClock size={16} />,
  "task.due": <Timer size={16} />,
};

const TYPE_ACTION: Record<AppNotification["type"], string> = {
  "board.invite": "Review",
  "chat.group": "Open",
  "chat.message": "Reply",
  "chat.mention": "Reply",
  "chat.reply": "Reply",
  "chat.reaction": "View",
  "call.started": "Join",
  "event.invite": "View",
  reminder: "View",
  "event.reminder": "Join",
  "task.due": "Open",
};

export default function InboxPage() {
  const { account, loading, logout } = useAuth();
  const { items, unread, markAllRead } = useNotifications();

  const needsYou = useMemo(
    () => items.filter((n) => !n.read && NEEDS_YOU.includes(n.type)),
    [items]
  );
  const fyi = useMemo(
    () => items.filter((n) => n.read || !NEEDS_YOU.includes(n.type)),
    [items]
  );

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
              {items.length} item{items.length === 1 ? "" : "s"}
              {unread > 0 && ` · ${unread} need${unread === 1 ? "s" : ""} you`}
            </p>
          </div>
          <div className="page-head-right">
            {unread > 0 && (
              <button className="btn-secondary sm" onClick={markAllRead}>
                ✓ Clear read
              </button>
            )}
            <ThemeToggle />
          </div>
        </header>

        <main className="inbox">
          {items.length === 0 ? (
            <div className="panel empty-state" style={{ textAlign: "center", padding: 40 }}>
              <p style={{ fontSize: 28, opacity: 0.5 }}><Inbox size={30} /></p>
              <p>You're all caught up.</p>
              <p className="muted-note">
                Board invites, group-chat adds, calls and offline messages land here.
              </p>
            </div>
          ) : (
            <>
              {needsYou.length > 0 && (
                <section className="inbox-section">
                  <h2 className="inbox-heading">Needs you</h2>
                  {needsYou.map((n) => (
                    <InboxRow key={n.id} n={n} urgent />
                  ))}
                </section>
              )}
              {fyi.length > 0 && (
                <section className="inbox-section">
                  <h2 className="inbox-heading">FYI</h2>
                  {fyi.map((n) => (
                    <InboxRow key={n.id} n={n} />
                  ))}
                </section>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}

function InboxRow({ n, urgent = false }: { n: AppNotification; urgent?: boolean }) {
  return (
    <Link href={n.link} className={urgent ? "inbox-row urgent" : "inbox-row"}>
      <span className="inbox-icon">{TYPE_ICON[n.type]}</span>
      <span className="inbox-text">
        <strong>{n.title}</strong>
        {n.body && <span>{n.body}</span>}
      </span>
      {urgent ? (
        <span className="btn-secondary sm">{TYPE_ACTION[n.type]}</span>
      ) : (
        <span className="recent-meta">{timeAgo(n.ts)}</span>
      )}
    </Link>
  );
}
