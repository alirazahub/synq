"use client";
import { useEffect, useRef, useState } from "react";
import { useNotifications } from "../hooks/useNotifications";
import { timeAgo } from "../lib/format";

const TYPE_ICONS: Record<string, string> = {
  "board.invite": "📋",
  "chat.group": "👥",
  "chat.message": "💬",
  "chat.mention": "＠",
  "chat.reply": "🧵",
  "chat.reaction": "☺",
  "call.started": "📹",
  "event.invite": "📅",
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
        🔔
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
                  <a href={n.link} className={n.read ? "bell-item" : "bell-item unread"}>
                    <span className="bell-icon">{TYPE_ICONS[n.type] ?? "•"}</span>
                    <span className="bell-text">
                      <span className="bell-title">{n.title}</span>
                      <span className="bell-body">{n.body}</span>
                    </span>
                    <span className="bell-time">{timeAgo(n.ts)}</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
          <a href="/inbox" className="bell-all">
            View all in Inbox →
          </a>
        </div>
      )}
    </div>
  );
}
