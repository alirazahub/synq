"use client";
import Link from "next/link";
import { Wordmark } from "../../components/Logo";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { orgOf, type BoardTemplate } from "@liveboard/shared";
import { SOCKET_URL } from "../../lib/socket";
import { authHeaders } from "../../lib/auth";
import { useAuth } from "../../hooks/useAuth";
import { ThemeToggle } from "../../components/ThemeToggle";
import { Calendar, ClipboardList, MessageSquare, TrendingUp } from "lucide-react";

const TEMPLATES: { id: BoardTemplate; label: string; desc: string }[] = [
  { id: "kanban", label: "Kanban", desc: "To do · In progress · Done" },
  { id: "sprint", label: "Sprint", desc: "Backlog → Review → Done" },
  { id: "retro", label: "Retro", desc: "Went well · To improve · Actions" },
  { id: "blank", label: "Blank", desc: "One empty column" },
];

export default function WelcomePage() {
  const router = useRouter();
  const { account, loading } = useAuth();
  const [step, setStep] = useState(1);
  const [boardName, setBoardName] = useState("");
  const [template, setTemplate] = useState<BoardTemplate>("kanban");
  const [boardId, setBoardId] = useState<string | null>(null);
  const [emails, setEmails] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invited, setInvited] = useState<string[]>([]);

  if (!loading && !account) {
    if (typeof window !== "undefined") window.location.href = "/login?next=/welcome";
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

  const org = orgOf(account.email);

  async function createBoard() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${SOCKET_URL}/api/boards`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({
          ...(boardName.trim() ? { name: boardName.trim() } : {}),
          template,
        }),
      });
      if (!res.ok) throw new Error("Could not create the board");
      const { id } = (await res.json()) as { id: string };
      setBoardId(id);
      setStep(3);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create the board");
    } finally {
      setBusy(false);
    }
  }

  async function sendInvites() {
    if (!boardId) return;
    const list = emails
      .split(/[\s,;]+/)
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e.includes("@"));
    if (list.length === 0) {
      finish();
      return;
    }
    setBusy(true);
    setError(null);
    const ok: string[] = [];
    let firstError: string | null = null;
    for (const email of list) {
      try {
        const res = await fetch(`${SOCKET_URL}/api/boards/${boardId}/invites`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeaders() },
          body: JSON.stringify({ role: "editor", email }),
        });
        const data = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(data.error ?? `Could not invite ${email}`);
        ok.push(email);
      } catch (e) {
        firstError ??= e instanceof Error ? e.message : `Could not invite ${email}`;
      }
    }
    setInvited(ok);
    setBusy(false);
    if (firstError && ok.length === 0) setError(firstError);
    else finish(ok.length);
  }

  function finish(invitedCount = invited.length) {
    void invitedCount;
    router.push(boardId ? `/board/${boardId}` : "/");
  }

  return (
    <div className="home">
      <header className="topbar">
        <Link href="/" className="wordmark">
          <Wordmark />
        </Link>
        <ThemeToggle />
      </header>

      <main className="onboard-main">
        <div className="onboard-card panel">
          <div className="onboard-steps">
            {[1, 2, 3].map((n, i) => (
              <span key={n} className="onboard-step-wrap">
                {i > 0 && <span className={step >= n ? "onboard-bar on" : "onboard-bar"} />}
                <span
                  className={
                    step > n ? "onboard-dot done" : step === n ? "onboard-dot on" : "onboard-dot"
                  }
                >
                  {step > n ? "✓" : n}
                </span>
              </span>
            ))}
            <span className="onboard-legend">Workspace · First board · Invite</span>
          </div>

          {step === 1 && (
            <>
              <h1>Welcome, {account.name.split(" ")[0]} 👋</h1>
              <p className="onboard-sub">
                Your workspace is <strong>@{org}</strong> — everyone who signs up with an{" "}
                <strong>@{org}</strong> email automatically joins it. You can message them, add
                them to group chats, start video calls and invite them to boards.
              </p>
              <ul className="auth-points">
                <li><ClipboardList size={15} /> Boards for planning, with roles and live sync</li>
                <li><MessageSquare size={15} /> Org-wide messages with /task and /meet commands</li>
                <li><Calendar size={15} /> Meetings with built-in video calls</li>
                <li><TrendingUp size={15} /> A team overview that watches progress for you</li>
              </ul>
              <div className="onboard-actions">
                <button className="btn-primary" onClick={() => setStep(2)}>
                  Set up my workspace
                </button>
                <button className="btn-secondary" onClick={() => router.push("/")}>
                  Skip — take me in
                </button>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <h1>Create your first board</h1>
              <p className="onboard-sub">
                Boards are where work lives: drag & drop cards, assignees, due dates, checklists,
                WIP limits and undo/redo — synced live to everyone you invite.
              </p>
              <input
                value={boardName}
                onChange={(e) => setBoardName(e.target.value)}
                placeholder="Board name, e.g. Website revamp"
                maxLength={80}
                aria-label="Board name"
              />
              <div className="template-grid" style={{ marginTop: 10 }}>
                {TEMPLATES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={template === t.id ? "template-card active" : "template-card"}
                    onClick={() => setTemplate(t.id)}
                  >
                    <strong>{t.label}</strong>
                    <span>{t.desc}</span>
                  </button>
                ))}
              </div>
              {error && <p className="form-error">{error}</p>}
              <div className="onboard-actions">
                <button className="btn-primary" onClick={createBoard} disabled={busy}>
                  {busy ? "Creating…" : "Create board & continue"}
                </button>
                <button className="btn-secondary" onClick={() => router.push("/")}>
                  Skip
                </button>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <h1>Bring your team with you</h1>
              <p className="onboard-sub">
                Invite teammates to <strong>{boardName.trim() || "your board"}</strong> as editors.
                Direct invites are restricted to <strong>@{org}</strong> — they'll get a real-time
                notification the moment you send it.
              </p>
              <textarea
                value={emails}
                onChange={(e) => setEmails(e.target.value)}
                placeholder={`teammate1@${org}\nteammate2@${org}`}
                rows={4}
                aria-label="Teammate emails"
              />
              {error && <p className="form-error">{error}</p>}
              <div className="onboard-actions">
                <button className="btn-primary" onClick={sendInvites} disabled={busy}>
                  {busy ? "Inviting…" : emails.trim() ? "Send invites & open board" : "Open my board"}
                </button>
                <button className="btn-secondary" onClick={() => finish()}>
                  Skip
                </button>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
