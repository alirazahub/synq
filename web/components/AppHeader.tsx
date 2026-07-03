"use client";
import Link from "next/link";
import { Wordmark } from "./Logo";
import type { Account } from "@liveboard/shared";
import { NotificationBell } from "./NotificationBell";
import { ThemeToggle } from "./ThemeToggle";
import { AccountMenu } from "./AccountMenu";

/**
 * The shared application shell header: wordmark, primary navigation, and the
 * account cluster (bell, theme, account menu). Board pages keep their own
 * topbar because of the board-specific toolbars, but reuse AccountMenu.
 */
export function AppHeader({
  account,
  loading,
  active,
  onLogout,
}: {
  account: Account | null;
  loading: boolean;
  active: "boards" | "messages" | "none";
  onLogout: () => void;
}) {
  return (
    <header className="topbar app-header">
      <div className="topbar-left">
        <Link href="/" className="wordmark">
          <Wordmark />
        </Link>
        {account && (
          <nav className="main-nav" aria-label="Primary">
            <Link href="/" className={active === "boards" ? "nav-link active" : "nav-link"}>
              Boards
            </Link>
            <Link href="/messages" className={active === "messages" ? "nav-link active" : "nav-link"}>
              Messages
            </Link>
          </nav>
        )}
      </div>
      <div className="topbar-right">
        {!loading &&
          (account ? (
            <>
              <NotificationBell />
              <ThemeToggle />
              <AccountMenu account={account} onLogout={onLogout} />
            </>
          ) : (
            <>
              <ThemeToggle />
              <Link className="btn-secondary sm" href="/login">
                Sign in
              </Link>
              <Link className="btn-primary sm" href="/login?mode=register">
                Get started
              </Link>
            </>
          ))}
      </div>
    </header>
  );
}
