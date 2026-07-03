"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  Ban,
  CircleCheck,
  Search,
  ShieldCheck,
  ShieldOff,
  UserCheck,
  Users,
  Wifi,
} from "lucide-react";
import { orgOf, type OrgRole, type UserStatus } from "@liveboard/shared";
import { SOCKET_URL } from "../../lib/socket";
import { authHeaders } from "../../lib/auth";
import { useAuth } from "../../hooks/useAuth";
import { SideRail } from "../../components/SideRail";
import { NotificationBell } from "../../components/NotificationBell";
import { ThemeToggle } from "../../components/ThemeToggle";
import { Avatar } from "../../components/Avatar";
import { ProfileCard } from "../../components/ProfileCard";

interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: OrgRole;
  status: UserStatus;
  statusText: string;
  title: string;
  avatarUrl: string | null;
  disabled: boolean;
  createdAt: number;
  online: boolean;
}

const STATUS_LABEL: Record<UserStatus, string> = {
  active: "Active",
  away: "Away",
  busy: "Busy",
  dnd: "Do not disturb",
};

export default function AdminPage() {
  const { account, loading, logout } = useAuth();
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [profileFor, setProfileFor] = useState<string | null>(null);

  useEffect(() => {
    if (!account) return;
    fetch(`${SOCKET_URL}/api/admin/users`, { headers: authHeaders() })
      .then(async (r) => {
        const d = (await r.json()) as { users?: AdminUser[]; error?: string };
        if (!r.ok) throw new Error(d.error ?? "Could not load users");
        setUsers(d.users ?? []);
      })
      .catch((e: Error) => setError(e.message));
  }, [account]);

  const visible = useMemo(() => {
    if (!users) return [];
    const q = query.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.title.toLowerCase().includes(q)
    );
  }, [users, query]);

  if (!loading && !account) {
    if (typeof window !== "undefined") window.location.href = "/login?next=/admin";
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
  if (account.role !== "superadmin") {
    return (
      <div className="shell">
        <SideRail active="none" account={account} onLogout={logout} />
        <div className="shell-main">
          <main className="admin-denied">
            <ShieldOff size={40} />
            <h1>Superadmin only</h1>
            <p className="muted-note">
              User management is limited to your workspace superadmin.
            </p>
            <Link className="btn-secondary sm" href="/">Back home</Link>
          </main>
        </div>
      </div>
    );
  }

  async function patchUser(id: string, patch: Partial<Pick<AdminUser, "role" | "disabled">>) {
    setBusyId(id);
    setError(null);
    try {
      const res = await fetch(`${SOCKET_URL}/api/admin/users/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify(patch),
      });
      const d = (await res.json()) as { user?: AdminUser; error?: string };
      if (!res.ok || !d.user) throw new Error(d.error ?? "Update failed");
      setUsers((prev) => prev?.map((u) => (u.id === id ? d.user! : u)) ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Update failed");
    } finally {
      setBusyId(null);
    }
  }

  const total = users?.length ?? 0;
  const online = users?.filter((u) => u.online).length ?? 0;
  const admins = users?.filter((u) => u.role === "superadmin").length ?? 0;
  const disabled = users?.filter((u) => u.disabled).length ?? 0;

  return (
    <div className="shell">
      <SideRail active="admin" account={account} onLogout={logout} />
      <div className="shell-main">
        <header className="page-head">
          <div>
            <h1 className="page-title">
              <ShieldCheck size={20} /> Admin — user management
            </h1>
            <p className="page-meta">Everyone at @{orgOf(account.email)}</p>
          </div>
          <div className="page-head-right">
            <NotificationBell />
            <ThemeToggle />
          </div>
        </header>

        <main className="admin-page">
          <div className="kpi-row">
            <div className="kpi">
              <span className="kpi-label"><Users size={12} /> Members</span>
              <strong className="kpi-value">{total}</strong>
              <span className="kpi-sub">in your workspace</span>
            </div>
            <div className="kpi">
              <span className="kpi-label"><Wifi size={12} /> Online now</span>
              <strong className="kpi-value">{online}</strong>
              <span className="kpi-sub">connected this moment</span>
            </div>
            <div className="kpi">
              <span className="kpi-label"><ShieldCheck size={12} /> Superadmins</span>
              <strong className="kpi-value">{admins}</strong>
              <span className="kpi-sub">can manage users</span>
            </div>
            <div className="kpi">
              <span className="kpi-label"><Ban size={12} /> Deactivated</span>
              <strong className={disabled > 0 ? "kpi-value warn" : "kpi-value"}>{disabled}</strong>
              <span className="kpi-sub">sign-in blocked</span>
            </div>
          </div>

          <div className="panel admin-users">
            <div className="admin-toolbar">
              <div className="people-search">
                <Search size={13} />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search by name, email or title…"
                  aria-label="Search users"
                />
              </div>
              {error && <span className="form-error">{error}</span>}
            </div>

            {!users ? (
              <div className="board-loading"><div className="spinner" /></div>
            ) : (
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Member</th>
                    <th>Title</th>
                    <th>Status</th>
                    <th>Role</th>
                    <th>Joined</th>
                    <th>Account</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((u) => (
                    <tr key={u.id} className={u.disabled ? "row-disabled" : ""}>
                      <td>
                        <button
                          className="admin-user-cell as-btn"
                          onClick={() => setProfileFor(u.id)}
                          title={`View ${u.name}'s profile`}
                        >
                          <span className="admin-avatar-wrap">
                            <Avatar id={u.id} name={u.name} avatarUrl={u.avatarUrl} />
                            {u.online && !u.disabled && <span className="online-dot" />}
                          </span>
                          <div>
                            <strong>
                              {u.name}
                              {u.id === account.id && <span className="you-tag">you</span>}
                            </strong>
                            <span className="muted-note">{u.email}</span>
                          </div>
                        </button>
                      </td>
                      <td className="dim-cell">{u.title || "—"}</td>
                      <td>
                        <span className={`status-dot st-${u.status}`} />
                        {STATUS_LABEL[u.status]}
                        {u.statusText && <span className="muted-note"> · {u.statusText}</span>}
                      </td>
                      <td>
                        <select
                          value={u.role}
                          disabled={u.id === account.id || busyId === u.id}
                          onChange={(e) => void patchUser(u.id, { role: e.target.value as OrgRole })}
                          aria-label={`Role of ${u.name}`}
                        >
                          <option value="member">Member</option>
                          <option value="superadmin">Superadmin</option>
                        </select>
                      </td>
                      <td className="dim-cell">
                        {new Date(u.createdAt).toLocaleDateString(undefined, {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </td>
                      <td>
                        {u.id === account.id ? (
                          <span className="muted-note">—</span>
                        ) : u.disabled ? (
                          <button
                            className="btn-secondary sm"
                            disabled={busyId === u.id}
                            onClick={() => void patchUser(u.id, { disabled: false })}
                          >
                            <UserCheck size={13} /> Reactivate
                          </button>
                        ) : (
                          <button
                            className="btn-secondary sm danger"
                            disabled={busyId === u.id}
                            onClick={() => void patchUser(u.id, { disabled: true })}
                          >
                            <Ban size={13} /> Deactivate
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {visible.length === 0 && (
                    <tr>
                      <td colSpan={6} className="dim-cell">No one matches “{query}”.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
          </div>

          <p className="muted-note admin-footnote">
            <CircleCheck size={13} /> Deactivated members can no longer sign in; their history and
            task assignments are kept. The first account of a workspace is its superadmin.
          </p>
        </main>

        {profileFor && (
          <ProfileCard userId={profileFor} selfId={account.id} onClose={() => setProfileFor(null)} />
        )}
      </div>
    </div>
  );
}
