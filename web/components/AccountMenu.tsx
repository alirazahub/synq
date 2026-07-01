"use client";
import { useEffect, useRef, useState } from "react";
import { orgOf, type Account } from "@liveboard/shared";
import { colorForId, initials } from "../lib/format";

/** Avatar button with a professional account dropdown: identity, org, nav, sign out. */
export function AccountMenu({
  account,
  onLogout,
  placement = "top",
}: {
  account: Account;
  onLogout: () => void;
  /** "top": menu drops below (topbar). "rail": menu flies up-right (bottom of the side rail). */
  placement?: "top" | "rail";
}) {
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
    <div className="account-wrap" ref={ref}>
      <button
        className="account-btn"
        onClick={() => setOpen((v) => !v)}
        aria-label="Account menu"
        title={account.email}
      >
        <span className="assignee-avatar" style={{ background: colorForId(account.id) }}>
          {initials(account.name)}
        </span>
      </button>

      {open && (
        <div className={placement === "rail" ? "account-menu from-rail" : "account-menu"} role="menu">
          <div className="account-id">
            <span className="assignee-avatar lg" style={{ background: colorForId(account.id) }}>
              {initials(account.name)}
            </span>
            <div className="account-id-text">
              <strong>{account.name}</strong>
              <span className="muted-note">{account.email}</span>
              <span className="org-badge">@{orgOf(account.email)}</span>
            </div>
          </div>
          <div className="account-links">
            <a href="/">📋 My boards</a>
            <a href="/messages">💬 Messages</a>
            <a href="/board/demo">🧪 Demo board</a>
          </div>
          <button className="account-signout" onClick={onLogout}>
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
