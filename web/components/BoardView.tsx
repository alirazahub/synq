"use client";
import Link from "next/link";
import { Wordmark } from "./Logo";
import { Sk } from "./Skeleton";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Card, CardPriority } from "@liveboard/shared";
import { useBoard } from "../hooks/useBoard";
import { useAuth } from "../hooks/useAuth";
import { SOCKET_URL } from "../lib/socket";
import { authHeaders } from "../lib/auth";
import { Column, type DragPayload } from "./Column";
import { BoardListView } from "./BoardListView";
import { BoardTimelineView } from "./BoardTimelineView";
import { CardModal } from "./CardModal";
import { ActivityFeed } from "./ActivityFeed";
import { ChatPanel } from "./ChatPanel";
import { MembersPanel } from "./MembersPanel";
import { InsightsPanel } from "./InsightsPanel";
import { CommandPalette, type PaletteAction } from "./CommandPalette";
import { Cursors } from "./Cursors";
import { Toast } from "./Toast";
import { ThemeToggle } from "./ThemeToggle";
import { NotificationBell } from "./NotificationBell";
import { AccountMenu } from "./AccountMenu";

const PRIORITY_FILTERS: (CardPriority | "all")[] = ["all", "low", "medium", "high", "urgent"];
type Panel = "none" | "activity" | "chat" | "members" | "insights";
type ViewMode = "board" | "list" | "timeline";
const VIEW_TABS: { id: ViewMode; label: string }[] = [
  { id: "board", label: "Board" },
  { id: "list", label: "List" },
  { id: "timeline", label: "Timeline" },
];

export function BoardView({ boardId }: { boardId: string }) {
  const api = useBoard(boardId);
  const { account, logout } = useAuth();
  const { board, connection, error, accessDenied, canEdit } = api;

  const [query, setQuery] = useState("");
  const [priorityFilter, setPriorityFilter] = useState<CardPriority | "all">("all");
  /** "all" | "me" | "none" (unassigned) | a member's userId */
  const [assigneeFilter, setAssigneeFilter] = useState("all");
  const [openCardId, setOpenCardIdState] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>("none");
  const [view, setView] = useState<ViewMode>("board");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [addingCard, setAddingCard] = useState(false);
  const [copied, setCopied] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [readChatCount, setReadChatCount] = useState(0);

  const boardAreaRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragPayload | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // Opening/closing a card broadcasts focus so others see who's viewing what.
  const setOpenCardId = useCallback(
    (cardId: string | null) => {
      setOpenCardIdState(cardId);
      api.focusCard(cardId);
    },
    [api]
  );

  // socketId -> cardId, resolved to per-card viewer lists for the UI
  const cardViewers = useMemo(() => {
    const byCard: Record<string, { name: string; color: string }[]> = {};
    for (const [socketId, cardId] of Object.entries(api.cardFocus)) {
      if (socketId === api.selfId) continue;
      const person = api.people.find((p) => p.id === socketId);
      if (!person) continue;
      (byCard[cardId] ??= []).push({ name: person.name, color: person.color });
    }
    return byCard;
  }, [api.cardFocus, api.people, api.selfId]);

  const unreadChat = panel === "chat" ? 0 : Math.max(0, api.chat.length - readChatCount);
  useEffect(() => {
    if (panel === "chat") setReadChatCount(api.chat.length);
  }, [panel, api.chat.length]);

  const filtering =
    query.trim().length > 0 || priorityFilter !== "all" || assigneeFilter !== "all";
  const matches = useCallback(
    (cardId: string) => {
      const card = board?.cards[cardId];
      if (!card) return false;
      if (priorityFilter !== "all" && card.priority !== priorityFilter) return false;
      if (assigneeFilter === "me") {
        if (!account || !card.assignees.includes(account.id)) return false;
      } else if (assigneeFilter === "none") {
        if (card.assignees.length > 0) return false;
      } else if (assigneeFilter !== "all") {
        if (!card.assignees.includes(assigneeFilter)) return false;
      }
      const q = query.trim().toLowerCase();
      if (!q) return true;
      return (
        card.title.toLowerCase().includes(q) ||
        card.description.toLowerCase().includes(q) ||
        card.labels.some((l) => l.toLowerCase().includes(q))
      );
    },
    [board, query, priorityFilter, assigneeFilter, account]
  );

  /** Mirrors the server rule: locked cards are off-limits unless assigned or owner. */
  const canTouchCard = useCallback(
    (card: Card) => {
      if (!card.locked) return true;
      if (api.role === "owner") return true;
      return account !== null && card.assignees.includes(account.id);
    },
    [api.role, account]
  );

  // Keyboard shortcuts: Ctrl+K palette, Ctrl+Z / Ctrl+Shift+Z (or Ctrl+Y), "/" to search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !typing) {
        e.preventDefault();
        if (e.shiftKey) api.redo();
        else api.undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y" && !typing) {
        e.preventDefault();
        api.redo();
      } else if (e.key === "/" && !typing) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [api]);

  const onMouseMove = useCallback(
    (e: React.MouseEvent) => {
      const box = boardAreaRef.current?.getBoundingClientRect();
      if (!box) return;
      api.sendCursor((e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height);
    },
    [api]
  );

  const share = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard unavailable (http, permissions) — ignore
    }
  }, []);

  const exportBoard = useCallback(async () => {
    try {
      const res = await fetch(`${SOCKET_URL}/api/boards/${boardId}/export`, {
        headers: authHeaders(),
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `liveboard-${boardId}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // network failure — nothing to download
    }
  }, [boardId]);

  const paletteActions = useMemo<PaletteAction[]>(
    () => [
      ...(canEdit
        ? [
            { id: "undo", label: "Undo last change", hint: "Ctrl+Z", run: api.undo },
            { id: "redo", label: "Redo", hint: "Ctrl+Shift+Z", run: api.redo },
            { id: "add-card", label: "Add a card…", run: () => setAddingCard(true) },
            { id: "add-col", label: "Add a column", run: () => api.createColumn("New column") },
          ]
        : []),
      ...(account
        ? [
            {
              id: "my-tasks",
              label: "Show only my tasks",
              run: () => setAssigneeFilter((f) => (f === "me" ? "all" : "me")),
            },
          ]
        : []),
      { id: "chat", label: "Open chat", run: () => setPanel("chat") },
      { id: "activity", label: "Open activity feed", run: () => setPanel("activity") },
      { id: "members", label: "Open members panel", run: () => setPanel("members") },
      { id: "insights", label: "Open board insights", run: () => setPanel("insights") },
      { id: "share", label: "Copy share link", run: share },
      { id: "export", label: "Export board as JSON", run: exportBoard },
      {
        id: "theme",
        label: "Toggle light/dark theme",
        run: () => {
          const isLight = document.documentElement.dataset.theme === "light";
          if (isLight) delete document.documentElement.dataset.theme;
          else document.documentElement.dataset.theme = "light";
          localStorage.setItem("lb-theme", isLight ? "dark" : "light");
        },
      },
      { id: "home", label: "Go to home page", run: () => (window.location.href = "/") },
    ],
    [canEdit, account, api.undo, api.redo, api.createColumn, share, exportBoard]
  );

  const openCard = openCardId ? (board?.cards[openCardId] ?? null) : null;
  useEffect(() => {
    // Card deleted (possibly by someone else) while the modal was open
    if (openCardId && board && !board.cards[openCardId]) setOpenCardId(null);
  }, [openCardId, board]);

  const commitBoardName = () => {
    setEditingName(false);
    const n = nameDraft.trim();
    if (n && board && n !== board.name) api.renameBoard(n);
  };

  const connLabel = useMemo(() => {
    if (connection === "connected") return `${api.people.length} online`;
    return connection === "reconnecting" ? "reconnecting…" : "connecting…";
  }, [connection, api.people.length]);

  if (accessDenied) {
    return (
      <div className="home">
        <header className="topbar">
          <Link href="/" className="wordmark">
            <Wordmark />
          </Link>
          <ThemeToggle />
        </header>
        <main className="auth-main">
          <div className="panel auth-panel">
            <h2>
              {accessDenied.code === "not_found" ? "Board not found" : "No access to this board"}
            </h2>
            <p className="muted-note">{accessDenied.message}</p>
            <div className="stack" style={{ marginTop: 16 }}>
              {!account && (
                <Link
                  className="btn-primary"
                  style={{ textAlign: "center" }}
                  href={`/login?next=/board/${boardId}`}
                >
                  Sign in
                </Link>
              )}
              <Link className="btn-secondary" style={{ textAlign: "center" }} href="/">
                Back to home
              </Link>
            </div>
            {account && accessDenied.code !== "not_found" && (
              <p className="muted-note">
                Signed in as {account.name}. Ask the board owner for an invite link.
              </p>
            )}
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="board-page">
      <header className="topbar">
        <div className="topbar-left">
          <Link href="/" className="wordmark" title="All boards">
            <Wordmark />
          </Link>
          <span className="crumb-sep">/</span>
          {editingName && canEdit ? (
            <input
              className="board-name-input"
              value={nameDraft}
              autoFocus
              maxLength={80}
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={commitBoardName}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitBoardName();
                if (e.key === "Escape") setEditingName(false);
              }}
              aria-label="Board name"
            />
          ) : (
            <button
              className="board-name"
              title={canEdit ? "Rename board" : board?.name}
              onClick={() => {
                if (!canEdit) return;
                setNameDraft(board?.name ?? "");
                setEditingName(true);
              }}
            >
              {board?.name ?? "…"}
            </button>
          )}
          {!canEdit && <span className="role-badge role-viewer">view only</span>}
        </div>

        <div className="topbar-right">
          {canEdit && (
            <button className="btn-primary sm" onClick={() => setAddingCard(true)}>
              + Add card
            </button>
          )}
          {canEdit && (
            <div className="undo-group">
              <button className="icon-btn" disabled={!api.canUndo} onClick={api.undo} title="Undo (Ctrl+Z)">
                ↩
              </button>
              <button className="icon-btn" disabled={!api.canRedo} onClick={api.redo} title="Redo (Ctrl+Shift+Z)">
                ↪
              </button>
            </div>
          )}
          <button className="btn-secondary sm" onClick={share}>
            {copied ? "Copied!" : "Share"}
          </button>
          <button className="btn-secondary sm" onClick={exportBoard}>
            Export
          </button>
          <button
            className={panel === "members" ? "btn-secondary sm active" : "btn-secondary sm"}
            onClick={() => setPanel(panel === "members" ? "none" : "members")}
          >
            Members
          </button>
          <button
            className={panel === "chat" ? "btn-secondary sm active" : "btn-secondary sm"}
            onClick={() => setPanel(panel === "chat" ? "none" : "chat")}
          >
            Chat{unreadChat > 0 && <span className="badge">{unreadChat}</span>}
          </button>
          <button
            className={panel === "activity" ? "btn-secondary sm active" : "btn-secondary sm"}
            onClick={() => setPanel(panel === "activity" ? "none" : "activity")}
          >
            Activity
          </button>
          <button
            className={panel === "insights" ? "btn-secondary sm active" : "btn-secondary sm"}
            onClick={() => setPanel(panel === "insights" ? "none" : "insights")}
          >
            Insights
          </button>
          <div className="avatars">
            {api.people.slice(0, 6).map((p) => (
              <div key={p.id} className="avatar" style={{ background: p.color }} title={p.name}>
                {p.name?.[0] || "?"}
              </div>
            ))}
            {api.people.length > 6 && <div className="avatar more">+{api.people.length - 6}</div>}
          </div>
          <span className={connection === "connected" ? "conn on" : "conn"}>{connLabel}</span>
          {account && <NotificationBell />}
          <ThemeToggle />
          {account ? (
            <AccountMenu account={account} onLogout={logout} />
          ) : (
            <Link className="btn-secondary sm" href={`/login?next=/board/${boardId}`}>
              Sign in
            </Link>
          )}
        </div>
      </header>

      <div className="filterbar">
        <div className="view-tabs" role="tablist" aria-label="Board view">
          {VIEW_TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={view === t.id}
              className={view === t.id ? "view-tab active" : "view-tab"}
              onClick={() => setView(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <input
          ref={searchRef}
          className="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search cards…  ( / )"
          aria-label="Search cards"
        />
        <div className="seg">
          {PRIORITY_FILTERS.map((p) => (
            <button
              key={p}
              className={priorityFilter === p ? "seg-btn active" : "seg-btn"}
              onClick={() => setPriorityFilter(p)}
            >
              {p}
            </button>
          ))}
        </div>
        <select
          className={assigneeFilter === "all" ? "assignee-filter" : "assignee-filter active"}
          value={assigneeFilter}
          onChange={(e) => setAssigneeFilter(e.target.value)}
          aria-label="Filter by assignee"
        >
          <option value="all">Assignee: everyone</option>
          {account && <option value="me">My tasks</option>}
          <option value="none">Unassigned</option>
          {Object.entries(board?.members ?? {}).map(([id, m]) => (
            <option key={id} value={id}>
              {m.name}
            </option>
          ))}
        </select>
      </div>

      <main className="board-wrap">
        {!board ? (
          <div className="sk-board" aria-busy="true" aria-label="Connecting to board">
            {Array.from({ length: 4 }, (_, col) => (
              <div className="sk-col" key={col}>
                <Sk w={110} h={12} style={{ marginBottom: 4 }} />
                {Array.from({ length: 3 - (col % 2) }, (_, i) => (
                  <div className="sk-card" key={i}>
                    <Sk w="80%" h={13} />
                    <Sk w="55%" h={10} />
                  </div>
                ))}
              </div>
            ))}
          </div>
        ) : view === "list" ? (
          <BoardListView board={board} matches={matches} filtering={filtering} onOpenCard={setOpenCardId} />
        ) : view === "timeline" ? (
          <BoardTimelineView board={board} matches={matches} filtering={filtering} onOpenCard={setOpenCardId} />
        ) : (
          <div className="board" ref={boardAreaRef} onMouseMove={onMouseMove}>
            {board.columns.map((col, i) => (
              <Column
                key={col.id}
                column={col}
                board={board}
                matches={matches}
                filtering={filtering}
                canEdit={canEdit}
                canTouchCard={canTouchCard}
                cardViewers={cardViewers}
                dragRef={dragRef}
                index={i}
                columnCount={board.columns.length}
                onMoveCard={api.moveCard}
                onOpenCard={setOpenCardId}
                onDeleteCard={api.deleteCard}
                onRenameColumn={(title) => api.renameColumn(col.id, title)}
                onDeleteColumn={() => api.deleteColumn(col.id)}
                onMoveColumn={(idx) => api.moveColumn(col.id, idx)}
                onSetWip={(limit) => api.setWipLimit(col.id, limit)}
              />
            ))}
            {canEdit && (
              <button className="add-column" onClick={() => api.createColumn("New column")}>
                + Add column
              </button>
            )}
            <Cursors others={api.others} cursors={api.cursors} />
          </div>
        )}
      </main>

      <ActivityFeed
        entries={board?.activity ?? []}
        open={panel === "activity"}
        onClose={() => setPanel("none")}
      />
      <ChatPanel
        messages={api.chat}
        open={panel === "chat"}
        selfUserId={account?.id ?? null}
        typers={api.typers}
        onSend={api.sendChat}
        onTyping={api.sendTyping}
        onClose={() => setPanel("none")}
      />
      <InsightsPanel board={board} open={panel === "insights"} onClose={() => setPanel("none")} />
      {board && (
        <MembersPanel
          board={board}
          people={api.people}
          isOwner={api.role === "owner"}
          selfUserId={account?.id ?? null}
          open={panel === "members"}
          onClose={() => setPanel("none")}
          onSetRole={api.setMemberRole}
          onRemove={api.removeMember}
          onSetLinkAccess={api.setLinkAccess}
        />
      )}

      {openCard && (
        <CardModal
          card={openCard}
          canEdit={canEdit}
          isOwner={api.role === "owner"}
          selfUserId={account?.id ?? null}
          members={board?.members ?? {}}
          viewers={(cardViewers[openCard.id] ?? []).map((v) => v.name)}
          onClose={() => setOpenCardId(null)}
          onUpdate={(patch) => api.updateCard(openCard.id, patch)}
          onComment={(text) => api.commentOnCard(openCard.id, text)}
          onDelete={() => {
            api.deleteCard(openCard.id);
            setOpenCardId(null);
          }}
          onChecklistAdd={(text) => api.addChecklistItem(openCard.id, text)}
          onChecklistToggle={(itemId) => api.toggleChecklistItem(openCard.id, itemId)}
          onChecklistRemove={(itemId) => api.removeChecklistItem(openCard.id, itemId)}
          onAssign={(userId) => api.assignCard(openCard.id, userId)}
          onUnassign={(userId) => api.unassignCard(openCard.id, userId)}
          onSetLock={(locked) => api.setCardLock(openCard.id, locked)}
        />
      )}

      {paletteOpen && (
        <CommandPalette
          board={board}
          actions={paletteActions}
          onOpenCard={setOpenCardId}
          onClose={() => setPaletteOpen(false)}
        />
      )}

      {addingCard && board && (
        <AddCardModal
          columns={board.columns.map((c) => ({ id: c.id, title: c.title }))}
          onClose={() => setAddingCard(false)}
          onCreate={(columnId, title) => {
            api.createCard(columnId, title);
            setAddingCard(false);
          }}
        />
      )}

      {error && <Toast message={error.message} onDismiss={api.dismissError} />}
    </div>
  );
}

/** One place to add cards: asks for a title and which stage it starts in. */
function AddCardModal({
  columns,
  onClose,
  onCreate,
}: {
  columns: { id: string; title: string }[];
  onClose: () => void;
  onCreate: (columnId: string, title: string) => void;
}) {
  const [title, setTitle] = useState("");
  const [columnId, setColumnId] = useState(columns[0]?.id ?? "");

  const submit = () => {
    if (title.trim() && columnId) onCreate(columnId, title.trim());
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal cal-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <span className="modal-title">Add a card</span>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="cal-modal-form">
          <input
            autoFocus
            placeholder="What needs doing?"
            value={title}
            maxLength={140}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && submit()}
            aria-label="Card title"
          />
          <label className="stage-label">
            Stage
            <select value={columnId} onChange={(e) => setColumnId(e.target.value)} aria-label="Stage">
              {columns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </label>
          <div className="row">
            <button className="btn-primary sm" onClick={submit} disabled={!title.trim() || !columnId}>
              Add card
            </button>
            <button className="btn-secondary sm" onClick={onClose}>
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
