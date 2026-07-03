"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AlarmClock,
  AtSign,
  Bell,
  Calendar,
  CalendarClock,
  ClipboardList,
  MessageSquare,
  MessagesSquare,
  SmilePlus,
  Timer,
  Users,
  Video,
} from "lucide-react";
import { useNotifications } from "../hooks/useNotifications";
import { timeAgo } from "../lib/format";

const TYPE_ICONS: Record<string, ReactNode> = {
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

export function NotificationBell() {
  const { items, unread, markAllRead } = useNotifications();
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

  return (
    <div className="bell-wrap" ref={ref}>
      <button
        className="icon-btn bell"
        onClick={() => setOpen((v) => !v)}
        aria-label={unread > 0 ? `Notifications (${unread} unread)` : "Notifications"}
        title="Notifications"
      >
        <Bell size={17} />
        {unread > 0 && <span className="bell-badge">{unread > 9 ? "9+" : unread}</span>}
      </button>

      {open && (
        <div className="bell-menu" role="menu">
          <div className="bell-head">
            <strong>Notifications</strong>
            {unread > 0 && (
              <button className="bell-mark" onClick={markAllRead}>
                Mark all read
              </button>
            )}
          </div>
          {items.length === 0 ? (
            <p className="muted-note bell-empty">Nothing yet — invites and messages land here.</p>
          ) : (
            <ul className="bell-list">
              {items.slice(0, 12).map((n) => (
                <li key={n.id}>
                  <Link href={n.link} className={n.read ? "bell-item" : "bell-item unread"}>
                    <span className="bell-icon">{TYPE_ICONS[n.type] ?? "•"}</span>
                    <span className="bell-text">
                      <span className="bell-title">{n.title}</span>
                      <span className="bell-body">{n.body}</span>
                    </span>
                    <span className="bell-time">{timeAgo(n.ts)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Link href="/inbox" className="bell-all">
            View all in Inbox →
          </Link>
        </div>
      )}
    </div>
  );
}
