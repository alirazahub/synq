"use client";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import type { Attachment, Conversation, DirectMessage, OrgPerson } from "@liveboard/shared";
import { SOCKET_URL } from "../../lib/socket";
import { authHeaders } from "../../lib/auth";
import { getAppSocket } from "../../lib/app-socket";
import { useAuth } from "../../hooks/useAuth";
import { useCall } from "../../hooks/useCall";
import { CallPanel } from "../../components/CallPanel";
import { ThemeToggle } from "../../components/ThemeToggle";
import { SideRail } from "../../components/SideRail";
import { clockTime, colorForId, initials } from "../../lib/format";

const EMOJIS = [
  "😀", "😂", "😊", "😍", "🤔", "😎", "😢", "😅", "🙌", "👏", "👍", "👎",
  "🙏", "💪", "🔥", "✨", "🎉", "🚀", "❤️", "💛", "💯", "✅", "❌", "⚡",
  "☕", "🍕", "🎯", "📌", "💡", "🐛", "👀", "🤝",
];
const QUICK_REACTIONS = ["👍", "❤️", "😂", "🎉", "👀", "🚀"];

const URL_RE = /(https?:\/\/[^\s]+)/g;

/** Render message text with clickable links (React nodes only — XSS-safe). */
function linkify(text: string) {
  // Split with the global regex, but test each part with a fresh anchored one:
  // global regexes keep lastIndex state across .test() calls and misfire.
  return text.split(URL_RE).map((part, i) =>
    /^https?:\/\//.test(part) ? (
      <a key={i} href={part} target="_blank" rel="noreferrer noopener">
        {part}
      </a>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    )
  );
}

function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

interface BoardPick {
  id: string;
  name: string;
  role: string;
}

export default function MessagesPage() {
  const { account, loading, logout } = useAuth();
  const [org, setOrg] = useState("");
  const [people, setPeople] = useState<OrgPerson[]>([]);
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [taskDraft, setTaskDraft] = useState<string | null>(null);
  const [taskBoards, setTaskBoards] = useState<BoardPick[]>([]);
  const [taskBoard, setTaskBoard] = useState("");
  const [groupMode, setGroupMode] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [groupPick, setGroupPick] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [reactFor, setReactFor] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const active = convs.find((c) => c.id === activeId) ?? null;
  const call = useCall(activeId);
  const activeCallCount = activeId ? (call.counts[activeId] ?? 0) : 0;

  /* Initial data: org directory + my conversations (+ deep link ?c=<id>) */
  useEffect(() => {
    if (!account) return;
    fetch(`${SOCKET_URL}/api/org/people`, { headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : { org: "", people: [] }))
      .then((d: { org: string; people: OrgPerson[] }) => {
        setOrg(d.org);
        setPeople(d.people);
      })
      .catch(() => {});
    fetch(`${SOCKET_URL}/api/conversations`, { headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : { conversations: [] }))
      .then((d: { conversations: Conversation[] }) => {
        setConvs(d.conversations);
        const params = new URLSearchParams(window.location.search);
        const wanted = params.get("c");
        if (wanted && d.conversations.some((c) => c.id === wanted)) {
          setActiveId(wanted);
          if (params.get("call") === "1") wantCallRef.current = wanted;
        }
      })
      .catch(() => {});
  }, [account]);

  /* Deep link ?call=1 — join the meeting as soon as the conversation is open. */
  const wantCallRef = useRef<string | null>(null);
  useEffect(() => {
    if (activeId && wantCallRef.current === activeId && !call.inCall) {
      wantCallRef.current = null;
      call.join();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, call.inCall]);

  /* Live events: new messages and new conversations */
  useEffect(() => {
    if (!account) return;
    const socket = getAppSocket();
    if (!socket) return;
    const onDm = (m: DirectMessage) => {
      setMessages((cur) => (m.convId === activeIdRef.current ? [...cur, m] : cur));
      setConvs((cur) =>
        [...cur]
          .map((c) =>
            c.id === m.convId
              ? { ...c, lastTs: m.ts, lastPreview: `${m.authorName}: ${m.text.slice(0, 80)}` }
              : c
          )
          .sort((a, b) => b.lastTs - a.lastTs)
      );
    };
    const onConv = (c: Conversation) => setConvs((cur) => [c, ...cur.filter((x) => x.id !== c.id)]);
    const onReact = (p: { convId: string; messageId: string; reactions: Record<string, string[]> }) => {
      if (p.convId !== activeIdRef.current) return;
      setMessages((cur) =>
        cur.map((m) => (m.id === p.messageId ? { ...m, reactions: p.reactions } : m))
      );
    };
    socket.on("dm:new", onDm);
    socket.on("conv:new", onConv);
    socket.on("dm:react", onReact);
    return () => {
      socket.off("dm:new", onDm);
      socket.off("conv:new", onConv);
      socket.off("dm:react", onReact);
    };
  }, [account]);

  // Ref mirror so the socket handler sees the current selection without rebinding.
  const activeIdRef = useRef<string | null>(null);
  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);

  /* Load the thread when a conversation is selected */
  useEffect(() => {
    if (!activeId) return;
    setMessages([]);
    fetch(`${SOCKET_URL}/api/conversations/${activeId}/messages`, { headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : { messages: [] }))
      .then((d: { messages: DirectMessage[] }) => setMessages(d.messages))
      .catch(() => {});
  }, [activeId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  const openDm = useCallback(async (userId: string) => {
    setError(null);
    try {
      const res = await fetch(`${SOCKET_URL}/api/conversations`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ kind: "dm", userId }),
      });
      const data = (await res.json()) as { conversation?: Conversation; error?: string };
      if (!res.ok || !data.conversation) throw new Error(data.error ?? "Could not open chat");
      setConvs((cur) =>
        cur.some((c) => c.id === data.conversation!.id) ? cur : [data.conversation!, ...cur]
      );
      setActiveId(data.conversation.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open chat");
    }
  }, []);

  const createGroup = useCallback(async () => {
    if (!groupName.trim() || groupPick.size === 0) return;
    setError(null);
    try {
      const res = await fetch(`${SOCKET_URL}/api/conversations`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({
          kind: "group",
          name: groupName.trim(),
          memberIds: [...groupPick],
        }),
      });
      const data = (await res.json()) as { conversation?: Conversation; error?: string };
      if (!res.ok || !data.conversation) throw new Error(data.error ?? "Could not create group");
      setConvs((cur) => [data.conversation!, ...cur]);
      setActiveId(data.conversation.id);
      setGroupMode(false);
      setGroupName("");
      setGroupPick(new Set());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create group");
    }
  }, [groupName, groupPick]);

  /** Slash commands: `/task Title` creates a card, `/meet Title` schedules a meeting. */
  const send = useCallback(() => {
    const text = draft.trim();
    if (!text || !activeId) return;

    if (text.toLowerCase().startsWith("/task ")) {
      const title = text.slice(6).trim();
      if (!title) return;
      setTaskDraft(title);
      setDraft("");
      fetch(`${SOCKET_URL}/api/boards`, { headers: authHeaders() })
        .then((r) => (r.ok ? r.json() : { boards: [] }))
        .then((d: { boards: BoardPick[] }) => {
          const editable = d.boards.filter((b) => b.role !== "viewer");
          setTaskBoards(editable);
          if (editable[0]) setTaskBoard(editable[0].id);
        })
        .catch(() => {});
      return;
    }

    if (text.toLowerCase().startsWith("/meet ")) {
      const title = text.slice(6).trim();
      if (!title) return;
      setDraft("");
      const startTs = Date.now() + 15 * 60_000;
      fetch(`${SOCKET_URL}/api/events`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({
          title,
          startTs,
          durationMin: 30,
          participantIds: active?.memberIds ?? [],
          conversationId: activeId,
        }),
      })
        .then(async (r) => {
          const d = (await r.json()) as { event?: { startTs: number }; error?: string };
          if (!r.ok || !d.event) throw new Error(d.error ?? "Could not schedule");
          const when = new Date(d.event.startTs).toLocaleTimeString(undefined, {
            hour: "numeric",
            minute: "2-digit",
          });
          getAppSocket()?.emit("dm:send", {
            convId: activeId,
            text: `📅 ${title} — ${when} · 30 min · join from the call button here or /calendar`,
          });
        })
        .catch((e: unknown) => setError(e instanceof Error ? e.message : "Could not schedule"));
      return;
    }

    getAppSocket()?.emit("dm:send", { convId: activeId, text });
    setDraft("");
    setEmojiOpen(false);
  }, [draft, activeId, active]);

  /** Confirm the pending /task command against the chosen board. */
  const createTask = useCallback(async () => {
    if (!taskDraft || !taskBoard || !activeId) return;
    try {
      const res = await fetch(`${SOCKET_URL}/api/boards/${taskBoard}/cards`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ title: taskDraft, assignSelf: true }),
      });
      const data = (await res.json()) as { boardName?: string; error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not create task");
      getAppSocket()?.emit("dm:send", {
        convId: activeId,
        text: `✅ Task created: "${taskDraft}" → ${data.boardName} · ${window.location.origin}/board/${taskBoard}`,
      });
      setTaskDraft(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create task");
    }
  }, [taskDraft, taskBoard, activeId]);

  /** Upload the picked file, then send it as its own message immediately. */
  const sendFile = useCallback(
    async (file: File) => {
      if (!activeId) return;
      if (file.size > 8 * 1024 * 1024) {
        setError("Files are limited to 8 MB");
        return;
      }
      setUploading(true);
      setError(null);
      try {
        const res = await fetch(`${SOCKET_URL}/api/upload?name=${encodeURIComponent(file.name)}`, {
          method: "POST",
          headers: {
            "Content-Type": "application/octet-stream",
            "X-File-Mime": file.type || "application/octet-stream",
            ...authHeaders(),
          },
          body: file,
        });
        const data = (await res.json()) as { attachment?: Attachment; error?: string };
        if (!res.ok || !data.attachment) throw new Error(data.error ?? "Upload failed");
        getAppSocket()?.emit("dm:send", { convId: activeId, text: "", attachment: data.attachment });
      } catch (e) {
        setError(e instanceof Error ? e.message : "Upload failed");
      } finally {
        setUploading(false);
        if (fileRef.current) fileRef.current.value = "";
      }
    },
    [activeId]
  );

  const react = useCallback(
    (messageId: string, emoji: string) => {
      if (!activeId) return;
      getAppSocket()?.emit("dm:react", { convId: activeId, messageId, emoji });
      setReactFor(null);
    },
    [activeId]
  );

  const convTitle = (c: Conversation) =>
    c.kind === "group"
      ? c.name
      : (c.memberIds.filter((id) => id !== account?.id).map((id) => c.memberNames[id])[0] ??
        "Direct message");

  if (!loading && !account) {
    return (
      <div className="home">
        <header className="topbar">
          <a href="/" className="wordmark">
            live<span className="dot">•</span>board
          </a>
          <ThemeToggle />
        </header>
        <main className="auth-main">
          <div className="panel auth-panel">
            <h2>Messages are for signed-in users</h2>
            <p className="muted-note">
              Sign in to message people in your organization and create group chats.
            </p>
            <a className="btn-primary" style={{ textAlign: "center", marginTop: 16 }} href="/login?next=/messages">
              Sign in
            </a>
          </div>
        </main>
      </div>
    );
  }

  if (!account) {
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
      <SideRail active="messages" account={account} onLogout={logout} />
      <main className="messages-wrap shell-main">
        <aside className="msg-side">
          <div className="ws-head">
            <strong className="ws-name">{org ? org.split(".")[0] : "…"}</strong>
            <button
              className={groupMode ? "icon-btn sm active" : "icon-btn sm"}
              onClick={() => setGroupMode((v) => !v)}
              title="New group chat"
              aria-label="New group chat"
            >
              ✎
            </button>
          </div>

          {groupMode && (
            <div className="group-form">
              <input
                value={groupName}
                maxLength={60}
                placeholder="Group name"
                onChange={(e) => setGroupName(e.target.value)}
                aria-label="Group name"
              />
              <div className="group-picks">
                {people.map((p) => (
                  <label key={p.id} className="group-pick">
                    <input
                      type="checkbox"
                      checked={groupPick.has(p.id)}
                      onChange={(e) => {
                        const next = new Set(groupPick);
                        if (e.target.checked) next.add(p.id);
                        else next.delete(p.id);
                        setGroupPick(next);
                      }}
                    />
                    {p.name}
                  </label>
                ))}
                {people.length === 0 && (
                  <p className="muted-note">Nobody else from @{org} has an account yet.</p>
                )}
              </div>
              <button
                className="btn-primary sm"
                disabled={!groupName.trim() || groupPick.size === 0}
                onClick={createGroup}
              >
                Create group chat
              </button>
            </div>
          )}

          <div className="msg-side-head">
            <h3>Channels</h3>
          </div>
          <ul className="conv-list">
            {convs.filter((c) => c.kind === "group").map((c) => (
              <li key={c.id}>
                <button
                  className={c.id === activeId ? "conv-item channel active" : "conv-item channel"}
                  onClick={() => setActiveId(c.id)}
                >
                  <span className="channel-hash">#</span>
                  <span className="conv-name">{c.name}</span>
                  {(call.counts[c.id] ?? 0) > 0 && (
                    <span className="conv-call-badge" title="Call in progress">
                      📹 {call.counts[c.id]}
                    </span>
                  )}
                </button>
              </li>
            ))}
            {convs.filter((c) => c.kind === "group").length === 0 && (
              <p className="muted-note" style={{ padding: "0 12px" }}>
                No group chats yet — click ✎ to create one.
              </p>
            )}
          </ul>

          <div className="msg-side-head">
            <h3>Direct</h3>
          </div>
          <ul className="conv-list">
            {convs.filter((c) => c.kind === "dm").map((c) => (
              <li key={c.id}>
                <button
                  className={c.id === activeId ? "conv-item active" : "conv-item"}
                  onClick={() => setActiveId(c.id)}
                >
                  <span
                    className="assignee-avatar sm"
                    style={{
                      background: colorForId(c.memberIds.find((id) => id !== account?.id) ?? c.id),
                    }}
                  >
                    {initials(convTitle(c))}
                  </span>
                  <span className="conv-name">{convTitle(c)}</span>
                  {(call.counts[c.id] ?? 0) > 0 && (
                    <span className="conv-call-badge" title="Call in progress">
                      📹 {call.counts[c.id]}
                    </span>
                  )}
                </button>
              </li>
            ))}
            {convs.filter((c) => c.kind === "dm").length === 0 && (
              <p className="muted-note" style={{ padding: "0 12px" }}>
                Message someone from the directory below.
              </p>
            )}
          </ul>

          <div className="msg-side-head">
            <h3>People in @{org || "…"}</h3>
          </div>
          <ul className="people-list">
            {people.map((p) => (
              <li key={p.id}>
                <button className="conv-item" onClick={() => openDm(p.id)} title={p.email}>
                  <span className="assignee-avatar" style={{ background: colorForId(p.id) }}>
                    {initials(p.name)}
                  </span>
                  <span className="conv-text">
                    <span className="conv-name">{p.name}</span>
                    <span className="conv-preview">{p.email}</span>
                  </span>
                  <span className="conv-msg-cta">Message</span>
                </button>
              </li>
            ))}
            {people.length === 0 && (
              <p className="muted-note" style={{ padding: "0 12px" }}>
                When teammates sign up with an @{org || "…"} email, they appear here.
              </p>
            )}
          </ul>
          {error && <p className="form-error" style={{ padding: "0 12px" }}>{error}</p>}
        </aside>

        <section className="msg-thread">
          {!active ? (
            <div className="msg-empty">
              <p>Select a chat, or message someone from your organization.</p>
              <p className="muted-note">
                Organizations are email domains — everyone @{org || "your domain"} can talk here.
              </p>
            </div>
          ) : (
            <>
              <div className="msg-thread-head">
                <strong>
                  {active.kind === "group" ? `# ${active.name}` : convTitle(active)}
                </strong>
                {active.kind === "group" && (
                  <span
                    className="muted-note"
                    title={active.memberIds.map((id) => active.memberNames[id]).join(", ")}
                  >
                    {active.memberIds.length} members
                  </span>
                )}
                <span className="thread-head-spacer" />
                {call.inCall ? (
                  <button className="btn-danger sm" onClick={call.leave}>
                    Leave call
                  </button>
                ) : (
                  <button
                    className={activeCallCount > 0 ? "btn-primary sm" : "btn-secondary sm"}
                    onClick={call.join}
                    title="Start a video call — audio and video go peer-to-peer"
                  >
                    📹 {activeCallCount > 0 ? `Join call (${activeCallCount})` : "Start call"}
                  </button>
                )}
              </div>

              {call.callError && <p className="form-error" style={{ padding: "8px 18px 0" }}>{call.callError}</p>}
              {call.inCall && (
                <CallPanel
                  localStream={call.localStream}
                  peers={call.peers}
                  micOn={call.micOn}
                  camOn={call.camOn}
                  onToggleMic={call.toggleMic}
                  onToggleCam={call.toggleCam}
                  onLeave={call.leave}
                />
              )}

              <div className="msg-scroll">
                {messages.map((m) => {
                  const mine = m.authorId === account?.id;
                  const reactions = Object.entries(m.reactions ?? {});
                  const isImage = m.attachment?.mime.startsWith("image/") ?? false;
                  const chip = m.text.startsWith("✅ Task created")
                    ? "task"
                    : m.text.startsWith("📅 ")
                      ? "event"
                      : null;
                  return (
                    <div key={m.id} className="dm-row">
                      <span
                        className="assignee-avatar dm-avatar"
                        style={{ background: colorForId(m.authorId) }}
                      >
                        {initials(m.authorName)}
                      </span>
                      <div className="dm-bubble">
                        <span className="dm-head">
                          <span className="dm-author">{mine ? "You" : m.authorName}</span>
                          <span className="dm-time">{clockTime(m.ts)}</span>
                        </span>
                        {m.attachment &&
                          (isImage ? (
                            <a href={`${SOCKET_URL}${m.attachment.url}`} target="_blank" rel="noreferrer noopener">
                              <img
                                className="dm-image"
                                src={`${SOCKET_URL}${m.attachment.url}`}
                                alt={m.attachment.name}
                                loading="lazy"
                              />
                            </a>
                          ) : (
                            <a
                              className="dm-file"
                              href={`${SOCKET_URL}${m.attachment.url}`}
                              download={m.attachment.name}
                              target="_blank"
                              rel="noreferrer noopener"
                            >
                              <span className="dm-file-icon">📎</span>
                              <span className="dm-file-meta">
                                <span className="dm-file-name">{m.attachment.name}</span>
                                <span className="dm-file-size">{fmtSize(m.attachment.size)}</span>
                              </span>
                            </a>
                          ))}
                        {m.text &&
                          (chip ? (
                            <p className={`dm-chip-msg ${chip}`}>{linkify(m.text)}</p>
                          ) : (
                            <p>{linkify(m.text)}</p>
                          ))}

                        <button
                          className="dm-react-add"
                          onClick={() => setReactFor(reactFor === m.id ? null : m.id)}
                          aria-label="Add reaction"
                          title="Add reaction"
                        >
                          ☺+
                        </button>
                        {reactFor === m.id && (
                          <div className="react-picker">
                            {QUICK_REACTIONS.map((e) => (
                              <button key={e} onClick={() => react(m.id, e)}>
                                {e}
                              </button>
                            ))}
                          </div>
                        )}

                        {reactions.length > 0 && (
                          <div className="dm-reactions">
                            {reactions.map(([emoji, userIds]) => (
                              <button
                                key={emoji}
                                className={
                                  account && userIds.includes(account.id)
                                    ? "react-chip mine"
                                    : "react-chip"
                                }
                                onClick={() => react(m.id, emoji)}
                                title={userIds
                                  .map((id) => active.memberNames[id] ?? "someone")
                                  .join(", ")}
                              >
                                {emoji} {userIds.length}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
                <div ref={endRef} />
              </div>

              {taskDraft && (
                <div className="task-confirm">
                  <span className="task-confirm-label">
                    ☑ Create task <strong>“{taskDraft}”</strong> in
                  </span>
                  {taskBoards.length === 0 ? (
                    <span className="muted-note">no editable boards — create one first</span>
                  ) : (
                    <select value={taskBoard} onChange={(e) => setTaskBoard(e.target.value)} aria-label="Board">
                      {taskBoards.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <button className="btn-primary sm" onClick={createTask} disabled={!taskBoard}>
                    Create
                  </button>
                  <button className="btn-secondary sm" onClick={() => setTaskDraft(null)}>
                    Cancel
                  </button>
                </div>
              )}

              <div className="msg-compose">
                <input
                  ref={fileRef}
                  type="file"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void sendFile(f);
                  }}
                  aria-label="Attach a file"
                />
                <button
                  className="icon-btn"
                  onClick={() => fileRef.current?.click()}
                  disabled={uploading}
                  title="Share a file or image (max 8 MB)"
                  aria-label="Attach file"
                >
                  {uploading ? "⏳" : "📎"}
                </button>
                <div className="emoji-wrap">
                  <button
                    className="icon-btn"
                    onClick={() => setEmojiOpen((v) => !v)}
                    title="Emoji"
                    aria-label="Emoji picker"
                  >
                    😊
                  </button>
                  {emojiOpen && (
                    <div className="emoji-menu">
                      {EMOJIS.map((e) => (
                        <button key={e} onClick={() => setDraft((d) => d + e)}>
                          {e}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <input
                  value={draft}
                  maxLength={500}
                  placeholder={`Message ${active.kind === "group" ? `#${active.name}` : convTitle(active)} — /task or /meet for actions`}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && send()}
                  aria-label="Message text"
                />
                <button className="btn-primary sm" onClick={send} disabled={!draft.trim()}>
                  Send
                </button>
              </div>
            </>
          )}
        </section>
      </main>
    </div>
  );
}
