"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { AlarmClock, CheckSquare, Info, Settings, ShieldCheck, SquareKanban, Video } from "lucide-react";
import type { Account } from "@liveboard/shared";
import { useNotifications } from "../hooks/useNotifications";
import { useMessageAlerts, type MessageToast } from "../hooks/useMessageAlerts";
import { AccountMenu } from "./AccountMenu";
import { LogoMark } from "./Logo";
import { IconCalendar, IconChart, IconChat, IconHome, IconInbox, IconVideo } from "./icons";

const TOAST_ICONS: Record<MessageToast["kind"], ReactNode> = {
  chat: <IconChat />,
  reminder: <AlarmClock size={15} />,
  meeting: <Video size={15} />,
  task: <CheckSquare size={15} />,
  info: <Info size={15} />,
};

export type RailPage =
  | "home"
  | "inbox"
  | "messages"
  | "meet"
  | "calendar"
  | "overview"
  | "board"
  | "boards"
  | "admin"
  | "settings"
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
      <Link href="/" className="rail-logo" title="Synq">
        <LogoMark size={28} />
      </Link>
      <div className="rail-items">
        <Link href="/" className={railCls(active === "home")} title="Home">
          <IconHome />
        </Link>
        <Link
          href="/boards"
          className={railCls(active === "boards" || active === "board")}
          title="Boards"
        >
          <SquareKanban size={19} />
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
        {account.role === "superadmin" && (
          <Link href="/admin" className={railCls(active === "admin")} title="Admin">
            <ShieldCheck size={19} />
          </Link>
        )}
      </div>
      <div className="rail-bottom">
        <Link href="/settings" className={railCls(active === "settings")} title="Settings">
          <Settings size={19} />
        </Link>
        <AccountMenu account={account} onLogout={onLogout} placement="rail" />
      </div>

      {toasts.length > 0 && (
        <div className="msg-toast-stack" role="status" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={`msg-toast toast-${t.kind}`}>
              <Link href={t.link} className="msg-toast-body" onClick={() => dismissToast(t.id)}>
                <span className="msg-toast-title">{TOAST_ICONS[t.kind]} {t.author}</span>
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
