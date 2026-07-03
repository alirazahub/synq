"use client";
import Link from "next/link";
import type { Account } from "@liveboard/shared";
import { useNotifications } from "../hooks/useNotifications";
import { useMessageAlerts } from "../hooks/useMessageAlerts";
import { AccountMenu } from "./AccountMenu";
import { IconCalendar, IconChart, IconChat, IconHome, IconInbox, IconVideo } from "./icons";

export type RailPage =
  | "home"
  | "inbox"
  | "messages"
  | "meet"
  | "calendar"
  | "overview"
  | "board"
  | "none";

/**
 * The fixed left icon rail — the app's primary navigation, mirroring the
 * Home / Inbox / Chat layout of the product mockups.
 */
export function SideRail({
  active,
  account,
  onLogout,
}: {
  active: RailPage;
  account: Account;
  onLogout: () => void;
}) {
  const { unread } = useNotifications();
  const { msgUnread, toasts, dismissToast } = useMessageAlerts(account);

  return (
    <nav className="rail" aria-label="Primary">
      <Link href="/" className="rail-logo" title="LiveBoard">
        <span className="rail-logo-dot" />
      </Link>
      <div className="rail-items">
        <Link href="/" className={railCls(active === "home")} title="Home">
          <IconHome />
        </Link>
        <Link href="/inbox" className={railCls(active === "inbox")} title="Inbox">
          <IconInbox />
          {unread > 0 && <span className="rail-dot" />}
        </Link>
        <Link href="/messages" className={railCls(active === "messages")} title="Messages">
          <IconChat />
          {msgUnread > 0 && (
            <span className="rail-badge">{msgUnread > 99 ? "99+" : msgUnread}</span>
          )}
        </Link>
        <Link href="/meet" className={railCls(active === "meet")} title="Meet">
          <IconVideo />
        </Link>
        <Link href="/calendar" className={railCls(active === "calendar")} title="Calendar">
          <IconCalendar />
        </Link>
        <Link href="/overview" className={railCls(active === "overview")} title="Overview">
          <IconChart />
        </Link>
      </div>
      <div className="rail-bottom">
        <AccountMenu account={account} onLogout={onLogout} placement="rail" />
      </div>

      {toasts.length > 0 && (
        <div className="msg-toast-stack" role="status" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className="msg-toast">
              <Link href={`/messages?c=${t.convId}`} className="msg-toast-body">
                <span className="msg-toast-title"><IconChat /> {t.author}</span>
                <span className="msg-toast-text">{t.text.slice(0, 110)}</span>
              </Link>
              <button
                className="msg-toast-close"
                onClick={() => dismissToast(t.id)}
                aria-label="Dismiss notification"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
    </nav>
  );
}

function railCls(isActive: boolean) {
  return isActive ? "rail-item active" : "rail-item";
}
