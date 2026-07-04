"use client";
import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ClipboardList, Plus, Search, X } from "lucide-react";
import type { BoardTemplate } from "@liveboard/shared";
import { SOCKET_URL } from "../../lib/socket";
import { authHeaders } from "../../lib/auth";
import { useAuth } from "../../hooks/useAuth";
import { SideRail } from "../../components/SideRail";
import { AppSkeleton, Sk } from "../../components/Skeleton";
import { NotificationBell } from "../../components/NotificationBell";
import { ThemeToggle } from "../../components/ThemeToggle";

interface BoardSummary {
  id: string;
  name: string;
  role: string;
}

interface BoardStats {
  id: string;
  total: number;
  done: number;
  overdue: number;
}

const TEMPLATES: { id: BoardTemplate; label: string; desc: string }[] = [
  { id: "kanban", label: "Kanban", desc: "To do · In progress · Done" },
  { id: "sprint", label: "Sprint", desc: "Backlog → Review → Done" },
  { id: "retro", label: "Retro", desc: "Went well · To improve · Actions" },
  { id: "blank", label: "Blank", desc: "One empty column" },
];

export default function BoardsPage() {
  const { account, loading, logout } = useAuth();
  const [boards, setBoards] = useState<BoardSummary[] | null>(null);
  const [stats, setStats] = useState<Record<string, BoardStats>>({});
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!account) return;
    const opts = { headers: authHeaders() };
    fetch(`${SOCKET_URL}/api/boards`, opts)
      .then((r) => (r.ok ? r.json() : { boards: [] }))
      .then((d: { boards: BoardSummary[] }) =>
        setBoards([...d.boards].sort((a, b) => a.name.localeCompare(b.name)))
      )
      .catch(() => setBoards([]));
    fetch(`${SOCKET_URL}/api/me/overview`, opts)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { boards?: BoardStats[] } | null) => {
        if (!d?.boards) return;
        setStats(Object.fromEntries(d.boards.map((b) => [b.id, b])));
      })
      .catch(() => {});
  }, [account]);

  const visible = useMemo(() => {
    if (!boards) return [];
    const q = query.trim().toLowerCase();
    return q ? boards.filter((b) => b.name.toLowerCase().includes(q)) : boards;
  }, [boards, query]);

  if (!loading && !account) {
    if (typeof window !== "undefined") window.location.href = "/login?next=/boards";
    return null;
  }
  if (loading || !account) {
    return <AppSkeleton page="grid" />;
  }

  return (
    <div className="shell">
      <SideRail active="boards" account={account} onLogout={logout} />
      <div className="shell-main">
        <header className="page-head">
          <div>
            <h1 className="page-title">Boards</h1>
            <p className="page-meta">
              {boards === null
                ? "Loading your boards…"
                : `${boards.length} board${boards.length === 1 ? "" : "s"} you belong to`}
            </p>
          </div>
          <div className="page-head-right">
            <div className="people-search boards-search">
              <Search size={13} />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search boards…"
                aria-label="Search boards"
              />
            </div>
            <button className="btn-primary sm" onClick={() => setCreating(true)}>
              <Plus size={14} /> New board
            </button>
            <NotificationBell />
            <ThemeToggle />
          </div>
        </header>

        <main className="boards-page">
          {boards === null ? (
            <div className="sk-grid">
              {Array.from({ length: 6 }, (_, i) => (
                <div className="sk-card" key={i}>
                  <Sk w="65%" h={15} />
                  <Sk w="40%" h={11} />
                  <Sk h={6} style={{ marginTop: 12, borderRadius: 99 }} />
                </div>
              ))}
            </div>
          ) : boards.length === 0 ? (
            <div className="boards-empty">
              <ClipboardList size={36} />
              <h2>No boards yet</h2>
              <p className="muted-note">Create your first board to start planning with your team.</p>
              <button className="btn-primary" onClick={() => setCreating(true)}>
                <Plus size={14} /> Create a board
              </button>
            </div>
          ) : (
            <>
              <div className="boards-grid">
                {visible.map((b) => {
                  const s = stats[b.id];
                  const pct = s && s.total > 0 ? Math.round((s.done / s.total) * 100) : null;
                  return (
                    <Link key={b.id} href={`/board/${b.id}`} className="board-tile">
                      <div className="board-tile-top">
                        <strong className="board-tile-name">{b.name}</strong>
                        <span className={`role-badge role-${b.role}`}>{b.role}</span>
                      </div>
                      {s ? (
                        <>
                          <div className="board-tile-meta">
                            <span>{s.done}/{s.total} done</span>
                            {s.overdue > 0 && (
                              <span className="board-tile-overdue">
                                <AlertTriangle size={12} /> {s.overdue} overdue
                              </span>
                            )}
                          </div>
                          <div className="board-tile-bar">
                            <span style={{ width: `${pct ?? 0}%` }} />
                          </div>
                        </>
                      ) : (
                        <div className="board-tile-meta">
                          <span className="muted-note">Open board →</span>
                        </div>
                      )}
                    </Link>
                  );
                })}
                <button className="board-tile new" onClick={() => setCreating(true)}>
                  <Plus size={20} />
                  <span>New board</span>
                </button>
              </div>
              {visible.length === 0 && (
                <p className="muted-note">No boards match “{query}”.</p>
              )}
              <JoinById />
            </>
          )}
        </main>
      </div>

      {creating && <NewBoardModal onClose={() => setCreating(false)} />}
    </div>
  );
}

function JoinById() {
  const router = useRouter();
  const [joinId, setJoinId] = useState("");
  function joinBoard(e: FormEvent) {
    e.preventDefault();
    const id = joinId.trim().replace(/[^a-zA-Z0-9_-]/g, "");
    if (id) router.push(`/board/${id}`);
  }
  return (
    <form onSubmit={joinBoard} className="boards-join">
      <span className="muted-note">Have a board ID or invite?</span>
      <input
        value={joinId}
        onChange={(e) => setJoinId(e.target.value)}
        placeholder="Join by ID, e.g. demo"
        aria-label="Board ID"
      />
      <button className="btn-secondary sm">Join</button>
    </form>
  );
}

function NewBoardModal({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [boardName, setBoardName] = useState("");
  const [template, setTemplate] = useState<BoardTemplate>("kanban");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function createBoard(e: FormEvent) {
    e.preventDefault();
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
      if (!res.ok) throw new Error(`Server responded ${res.status}`);
      const { id } = (await res.json()) as { id: string };
      router.push(`/board/${id}`);
    } catch {
      setError("Could not reach the server — is it running?");
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal cal-modal" role="dialog" aria-label="New board" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <span className="modal-title"><Plus size={15} /> New board</span>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>
        <form onSubmit={createBoard} className="stack">
          <input
            value={boardName}
            onChange={(e) => setBoardName(e.target.value)}
            placeholder="Board name (optional)"
            maxLength={80}
            autoFocus
            aria-label="Board name"
          />
          <div className="template-grid">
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
          <button className="btn-primary" disabled={busy}>
            {busy ? "Creating…" : "Create board"}
          </button>
        </form>
        {error && <p className="form-error">{error}</p>}
      </div>
    </div>
  );
}
