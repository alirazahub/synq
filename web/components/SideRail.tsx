"use client";
import type { Account } from "@liveboard/shared";
import { useNotifications } from "../hooks/useNotifications";
import { AccountMenu } from "./AccountMenu";
import { IconCalendar, IconChart, IconChat, IconHome, IconInbox } from "./icons";

export type RailPage =
  | "home"
  | "inbox"
  | "messages"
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

  return (
    <nav className="rail" aria-label="Primary">
      <a href="/" className="rail-logo" title="LiveBoard">
        <span className="rail-logo-dot" />
      </a>
      <div className="rail-items">
        <a href="/" className={railCls(active === "home")} title="Home">
          <IconHome />
        </a>
        <a href="/inbox" className={railCls(active === "inbox")} title="Inbox">
          <IconInbox />
          {unread > 0 && <span className="rail-dot" />}
        </a>
        <a href="/messages" className={railCls(active === "messages")} title="Messages">
          <IconChat />
        </a>
        <a href="/calendar" className={railCls(active === "calendar")} title="Calendar">
          <IconCalendar />
        </a>
        <a href="/overview" className={railCls(active === "overview")} title="Overview">
          <IconChart />
        </a>
      </div>
      <div className="rail-bottom">
        <AccountMenu account={account} onLogout={onLogout} placement="rail" />
      </div>
    </nav>
  );
}

function railCls(isActive: boolean) {
  return isActive ? "rail-item active" : "rail-item";
}
