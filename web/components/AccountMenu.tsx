"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ClipboardList, FlaskConical, MessageSquare, Settings, ShieldCheck } from "lucide-react";
import { orgOf, type Account } from "@liveboard/shared";
import { Avatar } from "./Avatar";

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
        <Avatar id={account.id} name={account.name} avatarUrl={account.avatarUrl} />
      </button>

      {open && (
        <div className={placement === "rail" ? "account-menu from-rail" : "account-menu"} role="menu">
          <div className="account-id">
            <Avatar id={account.id} name={account.name} avatarUrl={account.avatarUrl} size="lg" />
            <div className="account-id-text">
              <strong>{account.name}</strong>
              {account.title && <span className="muted-note">{account.title}</span>}
              <span className="muted-note">{account.email}</span>
              <span className="org-badge">@{orgOf(account.email)}</span>
            </div>
          </div>
          <div className="account-links">
            <Link href="/boards"><ClipboardList size={14} /> My boards</Link>
            <Link href="/messages"><MessageSquare size={14} /> Messages</Link>
            <Link href="/settings"><Settings size={14} /> Settings</Link>
            {account.role === "superadmin" && (
              <Link href="/admin"><ShieldCheck size={14} /> Admin</Link>
            )}
            <Link href="/board/demo"><FlaskConical size={14} /> Demo board</Link>
          </div>
          <button className="account-signout" onClick={onLogout}>
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
