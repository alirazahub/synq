"use client";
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
        <a href="/" className="wordmark">
          live<span className="dot">•</span>board
        </a>
        {account && (
          <nav className="main-nav" aria-label="Primary">
            <a href="/" className={active === "boards" ? "nav-link active" : "nav-link"}>
              Boards
            </a>
            <a href="/messages" className={active === "messages" ? "nav-link active" : "nav-link"}>
              Messages
            </a>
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
              <a className="btn-secondary sm" href="/login">
                Sign in
              </a>
              <a className="btn-primary sm" href="/login?mode=register">
                Get started
              </a>
            </>
          ))}
      </div>
    </header>
  );
}
