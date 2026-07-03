"use client";
import { useRef, useState } from "react";
import {
  BadgeCheck,
  Camera,
  Check,
  CircleDot,
  Clock,
  KeyRound,
  Loader2,
  MinusCircle,
  Moon,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import type { Account, UserStatus } from "@liveboard/shared";
import { SOCKET_URL } from "../../lib/socket";
import { authHeaders, setToken } from "../../lib/auth";
import { useAuth } from "../../hooks/useAuth";
import { SideRail } from "../../components/SideRail";
import { NotificationBell } from "../../components/NotificationBell";
import { ThemeToggle } from "../../components/ThemeToggle";
import { Avatar } from "../../components/Avatar";

const STATUS_OPTIONS: { value: UserStatus; label: string; icon: React.ReactNode }[] = [
  { value: "active", label: "Active", icon: <CircleDot size={14} /> },
  { value: "away", label: "Away", icon: <Clock size={14} /> },
  { value: "busy", label: "Busy", icon: <MinusCircle size={14} /> },
  { value: "dnd", label: "Do not disturb", icon: <Moon size={14} /> },
];

export default function SettingsPage() {
  const { account, loading, logout, setAccount } = useAuth();

  if (!loading && !account) {
    if (typeof window !== "undefined") window.location.href = "/login?next=/settings";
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

  return (
    <div className="shell">
      <SideRail active="none" account={account} onLogout={logout} />
      <div className="shell-main">
        <header className="page-head">
          <div>
            <h1 className="page-title">Settings</h1>
            <p className="page-meta">Your profile, availability and security</p>
          </div>
          <div className="page-head-right">
            <NotificationBell />
            <ThemeToggle />
          </div>
        </header>
        <main className="settings-page">
          <ProfileSection account={account} onSaved={setAccount} />
          <StatusSection account={account} onSaved={setAccount} />
          <PasswordSection />
        </main>
      </div>
    </div>
  );
}

async function patchMe(
  patch: Record<string, unknown>
): Promise<{ account: Account; token?: string }> {
  const res = await fetch(`${SOCKET_URL}/api/me`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify(patch),
  });
  const data = (await res.json()) as { account?: Account; token?: string; error?: string };
  if (!res.ok || !data.account) throw new Error(data.error ?? "Could not save changes");
  if (data.token) setToken(data.token);
  return { account: data.account, token: data.token };
}

function SaveState({ state }: { state: "idle" | "busy" | "done" }) {
  if (state === "busy") return <Loader2 size={14} className="spin" />;
  if (state === "done") return <span className="save-ok"><Check size={14} /> Saved</span>;
  return null;
}

/* ── Profile: picture, name, title ── */

function ProfileSection({
  account,
  onSaved,
}: {
  account: Account;
  onSaved: (a: Account) => void;
}) {
  const [name, setName] = useState(account.name);
  const [title, setTitle] = useState(account.title);
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function save(patch: Record<string, unknown>) {
    setState("busy");
    setError(null);
    try {
      const { account: next } = await patchMe(patch);
      onSaved(next);
      setState("done");
      setTimeout(() => setState("idle"), 1800);
    } catch (e) {
      setState("idle");
      setError(e instanceof Error ? e.message : "Could not save changes");
    }
  }

  async function uploadAvatar(file: File) {
    if (!file.type.startsWith("image/")) {
      setError("Profile picture must be an image");
      return;
    }
    setState("busy");
    setError(null);
    try {
      const res = await fetch(`${SOCKET_URL}/api/upload?name=${encodeURIComponent(file.name)}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          "X-File-Mime": file.type,
          ...authHeaders(),
        },
        body: file,
      });
      const data = (await res.json()) as { attachment?: { url: string }; error?: string };
      if (!res.ok || !data.attachment) throw new Error(data.error ?? "Upload failed");
      await save({ avatarUrl: data.attachment.url });
    } catch (e) {
      setState("idle");
      setError(e instanceof Error ? e.message : "Upload failed");
    }
  }

  return (
    <section className="panel settings-card">
      <h2 className="settings-card-title">Profile</h2>
      <div className="settings-profile-row">
        <div className="settings-avatar">
          <Avatar id={account.id} name={account.name} avatarUrl={account.avatarUrl} size="xl" />
          <div className="settings-avatar-actions">
            <button className="btn-secondary sm" onClick={() => fileRef.current?.click()}>
              <Camera size={13} /> Change photo
            </button>
            {account.avatarUrl && (
              <button className="btn-secondary sm danger" onClick={() => void save({ avatarUrl: null })}>
                <Trash2 size={13} /> Remove
              </button>
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void uploadAvatar(f);
              e.target.value = "";
            }}
          />
        </div>
        <div className="settings-fields">
          <label className="settings-field">
            <span>Full name</span>
            <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="settings-field">
            <span>Job title</span>
            <input
              value={title}
              maxLength={80}
              placeholder="e.g. Frontend Engineer"
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label className="settings-field">
            <span>Email</span>
            <input value={account.email} disabled />
          </label>
          <div className="settings-field">
            <span>Workspace role</span>
            <span className={`role-pill ${account.role}`}>
              {account.role === "superadmin" ? <ShieldCheck size={13} /> : <BadgeCheck size={13} />}
              {account.role === "superadmin" ? "Superadmin" : "Member"}
            </span>
          </div>
        </div>
      </div>
      {error && <p className="form-error">{error}</p>}
      <div className="settings-card-actions">
        <button
          className="btn-primary sm"
          disabled={state === "busy" || (name.trim() === account.name && title.trim() === account.title)}
          onClick={() => void save({ name: name.trim(), title: title.trim() })}
        >
          Save profile
        </button>
        <SaveState state={state} />
      </div>
    </section>
  );
}

/* ── Availability status ── */

function StatusSection({
  account,
  onSaved,
}: {
  account: Account;
  onSaved: (a: Account) => void;
}) {
  const [status, setStatus] = useState<UserStatus>(account.status);
  const [statusText, setStatusText] = useState(account.statusText);
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setState("busy");
    setError(null);
    try {
      const { account: next } = await patchMe({ status, statusText: statusText.trim() });
      onSaved(next);
      setState("done");
      setTimeout(() => setState("idle"), 1800);
    } catch (e) {
      setState("idle");
      setError(e instanceof Error ? e.message : "Could not save changes");
    }
  }

  return (
    <section className="panel settings-card">
      <h2 className="settings-card-title">Availability</h2>
      <div className="status-picker" role="radiogroup" aria-label="Availability status">
        {STATUS_OPTIONS.map((o) => (
          <button
            key={o.value}
            className={`status-chip st-${o.value} ${status === o.value ? "on" : ""}`}
            onClick={() => setStatus(o.value)}
            role="radio"
            aria-checked={status === o.value}
          >
            {o.icon} {o.label}
          </button>
        ))}
      </div>
      <label className="settings-field">
        <span>Status message</span>
        <input
          value={statusText}
          maxLength={120}
          placeholder="e.g. Out for lunch, back at 2pm"
          onChange={(e) => setStatusText(e.target.value)}
        />
      </label>
      {error && <p className="form-error">{error}</p>}
      <div className="settings-card-actions">
        <button
          className="btn-primary sm"
          disabled={state === "busy" || (status === account.status && statusText.trim() === account.statusText)}
          onClick={() => void save()}
        >
          Save status
        </button>
        <SaveState state={state} />
      </div>
    </section>
  );
}

/* ── Password change ── */

function PasswordSection() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (next.length < 8) {
      setError("New password must be at least 8 characters");
      return;
    }
    if (next !== confirm) {
      setError("New passwords do not match");
      return;
    }
    setState("busy");
    setError(null);
    try {
      const res = await fetch(`${SOCKET_URL}/api/me/password`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error ?? "Could not change the password");
      setCurrent("");
      setNext("");
      setConfirm("");
      setState("done");
      setTimeout(() => setState("idle"), 2500);
    } catch (e) {
      setState("idle");
      setError(e instanceof Error ? e.message : "Could not change the password");
    }
  }

  return (
    <section className="panel settings-card">
      <h2 className="settings-card-title"><KeyRound size={15} /> Password</h2>
      <div className="settings-fields three">
        <label className="settings-field">
          <span>Current password</span>
          <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        </label>
        <label className="settings-field">
          <span>New password</span>
          <input type="password" value={next} onChange={(e) => setNext(e.target.value)} />
        </label>
        <label className="settings-field">
          <span>Confirm new password</span>
          <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </label>
      </div>
      {error && <p className="form-error">{error}</p>}
      <div className="settings-card-actions">
        <button
          className="btn-primary sm"
          disabled={state === "busy" || !current || !next || !confirm}
          onClick={() => void save()}
        >
          Update password
        </button>
        <SaveState state={state} />
      </div>
    </section>
  );
}
