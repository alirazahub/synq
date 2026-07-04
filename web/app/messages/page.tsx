"use client";
import Link from "next/link";
import { Wordmark } from "../../components/Logo";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Attachment, Conversation, DirectMessage, OrgPerson } from "@liveboard/shared";
import { SOCKET_URL } from "../../lib/socket";
import { authHeaders } from "../../lib/auth";
import { getAppSocket } from "../../lib/app-socket";
import { useAuth } from "../../hooks/useAuth";
import { ThemeToggle } from "../../components/ThemeToggle";
import { SideRail } from "../../components/SideRail";
import { clockTime, colorForId, initials } from "../../lib/format";
import { renderMessage } from "../../lib/message-format";
import { notifyUnreadRefresh, setActiveConv } from "../../lib/chat-alerts";
import { ProfileCard } from "../../components/ProfileCard";
import { AppSkeleton, SkRows } from "../../components/Skeleton";
import { Avatar } from "../../components/Avatar";
import {
  AtSign,
  Bold,
  Braces,
  Calendar,
  ChevronLeft,
  CheckSquare,
  Code,
  Info,
  Inbox,
  Italic,
  MessageSquare,
  MessagesSquare,
  Paperclip,
  Pencil,
  Quote,
  Search,
  Send,
  Smile,
  SmilePlus,
  SquarePen,
  Star,
  Strikethrough,
  Trash2,
  UserRound,
  Users,
  Video,
  X,
} from "lucide-react";

const EMOJIS = [
  "😀", "😂", "😊", "😍", "🤔", "😎", "😢", "😅", "🙌", "👏", "👍", "👎",
  "🙏", "💪", "🔥", "✨", "🎉", "🚀", "❤️", "💛", "💯", "✅", "❌", "⚡",
  "☕", "🍕", "🎯", "📌", "💡", "🐛", "👀", "🤝",
];
const QUICK_REACTIONS = ["👍", "❤️", "😂", "🎉", "👀", "🚀"];
const GROUP_WINDOW_MS = 5 * 60_000;

interface BoardPick {
  id: string;
  name: string;
  role: string;
}

interface ChannelInfo {
  id: string;
  name: string;
  topic: string;
  members: number;
  joined: boolean;
}

interface SearchHit {
  message: DirectMessage;
  convId: string;
  convName: string;
}

interface PersonWithPresence extends OrgPerson {
  online?: boolean;
  /** currently in a meeting/call */
  busy?: boolean;
}

interface MeetDraft {
  title: string;
  mode: "instant" | "scheduled";
  /** datetime-local value for scheduled meetings */
  when: string;
  duration: number;
  invitees: Set<string>;
}

/** Next half-hour slot, formatted for <input type="datetime-local">. */
function nextSlotLocal(): string {
  const d = new Date(Date.now() + 30 * 60_000);
  d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

type SideView = "conv" | "unread" | "threads" | "mentions";

interface UnreadGroup {
  convId: string;
  convName: string;
  kind: string;
  messages: DirectMessage[];
}

interface ThreadDigest {
  convId: string;
  convName: string;
  parent: DirectMessage;
  replies: DirectMessage[];
  lastTs: number;
}

interface MentionItem {
  kind: "mention" | "reaction";
  convId: string;
  convName: string;
  message: DirectMessage;
  emoji?: string;
  by?: string[];
  ts: number;
}

function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function dayLabel(ts: number): string {
  const d = new Date(ts);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const start = new Date(d);
  start.setHours(0, 0, 0, 0);
  const diff = Math.round((today.getTime() - start.getTime()) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
}

export default function MessagesPage() {
  const { account, loading, logout } = useAuth();
  const [org, setOrg] = useState("");
  const [people, setPeople] = useState<PersonWithPresence[]>([]);
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [unread, setUnread] = useState<Record<string, number>>({});
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [view, setView] = useState<SideView>("conv");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [starred, setStarred] = useState<Set<string>>(new Set());
  const [unreadGroups, setUnreadGroups] = useState<UnreadGroup[] | null>(null);
  const [threadDigests, setThreadDigests] = useState<ThreadDigest[] | null>(null);
  const [mentionItems, setMentionItems] = useState<MentionItem[] | null>(null);
  const [threadFor, setThreadFor] = useState<string | null>(null);
  const [threadDraft, setThreadDraft] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [typers, setTypers] = useState<Record<string, string>>({}); // userId -> name (active conv)
  const [groupMode, setGroupMode] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [groupPick, setGroupPick] = useState<Set<string>>(new Set());
  const [browserOpen, setBrowserOpen] = useState(false);
  const [channels, setChannels] = useState<ChannelInfo[]>([]);
  const [chanName, setChanName] = useState("");
  const [chanTopic, setChanTopic] = useState("");
  const [searchQ, setSearchQ] = useState("");
  const [searchHits, setSearchHits] = useState<SearchHit[] | null>(null);
  const [mentionQ, setMentionQ] = useState<string | null>(null);
  const [mentionIdx, setMentionIdx] = useState(0);
  const [taskDraft, setTaskDraft] = useState<string | null>(null);
  const [taskBoards, setTaskBoards] = useState<BoardPick[]>([]);
  const [taskBoard, setTaskBoard] = useState("");
  const [meetDraft, setMeetDraft] = useState<MeetDraft | null>(null);
  const [inviteQuery, setInviteQuery] = useState("");
  const [profileFor, setProfileFor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [reactFor, setReactFor] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  /** Set right after the first page arrives — jump straight to the bottom. */
  const initialJumpRef = useRef(false);
  /** Blocks scroll-up pagination until the first bottom jump finishes. */
  const historyReadyRef = useRef(false);
  /** Sync guard — React state alone races with scroll events during prepends. */
  const loadingOlderRef = useRef(false);
  /** Scroll events fired while anchoring after a prepend must not re-fetch. */
  const suppressLoadOlderRef = useRef(false);
  /** Scroll metrics captured just before older messages are prepended. */
  const prependAnchorRef = useRef<{ height: number; top: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const typingSentAt = useRef(0);
  const typerTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const active = convs.find((c) => c.id === activeId) ?? null;
  const composerRef = useRef<HTMLTextAreaElement>(null);

  /* Starred conversations persist locally, like Slack's Starred section. */
  useEffect(() => {
    if (!account) return;
    try {
      const raw = localStorage.getItem(`lb-starred-${account.id}`);
      if (raw) setStarred(new Set(JSON.parse(raw) as string[]));
    } catch {
      // corrupted storage — start fresh
    }
  }, [account]);

  const toggleStar = useCallback(
    (convId: string) => {
      setStarred((cur) => {
        const next = new Set(cur);
        if (next.has(convId)) next.delete(convId);
        else next.add(convId);
        if (account) localStorage.setItem(`lb-starred-${account.id}`, JSON.stringify([...next]));
        return next;
      });
    },
    [account]
  );

  /** Open a conversation (from any view/list). */
  const openConv = useCallback((convId: string) => {
    setView("conv");
    setActiveId(convId);
  }, []);

  /* Lazy-load data for the Slack-style views. */
  useEffect(() => {
    if (!account || view === "conv") return;
    const opts = { headers: authHeaders() };
    if (view === "unread") {
      setUnreadGroups(null);
      fetch(`${SOCKET_URL}/api/me/unread`, opts)
        .then((r) => (r.ok ? r.json() : { groups: [] }))
        .then((d: { groups: UnreadGroup[] }) => setUnreadGroups(d.groups))
        .catch(() => setUnreadGroups([]));
    } else if (view === "threads") {
      setThreadDigests(null);
      fetch(`${SOCKET_URL}/api/me/threads`, opts)
        .then((r) => (r.ok ? r.json() : { threads: [] }))
        .then((d: { threads: ThreadDigest[] }) => setThreadDigests(d.threads))
        .catch(() => setThreadDigests([]));
    } else {
      setMentionItems(null);
      fetch(`${SOCKET_URL}/api/me/mentions`, opts)
        .then((r) => (r.ok ? r.json() : { items: [] }))
        .then((d: { items: MentionItem[] }) => setMentionItems(d.items))
        .catch(() => setMentionItems([]));
    }
  }, [account, view]);

  /* ── @mention autocomplete ──
   * Typing "@" (at start or after a space) opens a picker with the open
   * conversation's members, plus @channel/@here for channels and groups. */
  const mentionCandidates = useMemo(() => {
    if (mentionQ === null || !active || !account) return [];
    const members = active.memberIds
      .filter((id) => id !== account.id)
      .map((id) => ({ id, name: active.memberNames[id] ?? "" }))
      .filter((m) => m.name);
    const special =
      active.kind === "dm"
        ? []
        : [
            { id: "@channel", name: "channel" },
            { id: "@here", name: "here" },
          ];
    const q = mentionQ.toLowerCase();
    return [...members, ...special]
      .filter((m) => m.name.toLowerCase().includes(q))
      .slice(0, 6);
  }, [mentionQ, active, account]);

  /** Look backwards from the caret for an unfinished "@query" token. */
  const detectMention = useCallback((value: string, caret: number) => {
    const match = /(?:^|\s)@([\w .-]{0,30})$/.exec(value.slice(0, caret));
    setMentionQ(match ? match[1]! : null);
    setMentionIdx(0);
  }, []);

  /** Replace the "@query" being typed with the chosen "@Name ". */
  const insertMention = useCallback(
    (name: string) => {
      const el = composerRef.current;
      const caret = el?.selectionStart ?? draft.length;
      const before = draft.slice(0, caret).replace(/@[\w .-]*$/, `@${name} `);
      setDraft(before + draft.slice(caret));
      setMentionQ(null);
      requestAnimationFrame(() => {
        el?.focus();
        el?.setSelectionRange(before.length, before.length);
      });
    },
    [draft]
  );

  /** Wrap the composer selection in formatting markers (B/I/strike/code). */
  const wrapSelection = useCallback((before: string, after = before) => {
    const el = composerRef.current;
    if (!el) return;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    setDraft((d) => d.slice(0, start) + before + d.slice(start, end) + after + d.slice(end));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + before.length, end + before.length);
    });
  }, []);

  // Ref mirror so socket handlers see the current selection without rebinding.
  const activeIdRef = useRef<string | null>(null);
  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);

  const markRead = useCallback((convId: string) => {
    setUnread((cur) => {
      if (!cur[convId]) return cur;
      const next = { ...cur };
      delete next[convId];
      return next;
    });
    fetch(`${SOCKET_URL}/api/conversations/${convId}/read`, {
      method: "POST",
      headers: authHeaders(),
    })
      .then(() => notifyUnreadRefresh())
      .catch(() => {});
  }, []);

  /* Tell the global alerts hook which conversation is on screen so it
   * doesn't badge/ping for messages the user is already reading. */
  useEffect(() => {
    setActiveConv(view === "conv" ? activeId : null);
    return () => setActiveConv(null);
  }, [activeId, view]);

  /* Initial data: org directory + my conversations (+ deep link ?c=<id>) */
  useEffect(() => {
    if (!account) return;
    fetch(`${SOCKET_URL}/api/org/people`, { headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : { org: "", people: [] }))
      .then((d: { org: string; people: PersonWithPresence[] }) => {
        setOrg(d.org);
        setPeople(d.people);
      })
      .catch(() => {});
    fetch(`${SOCKET_URL}/api/conversations`, { headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : { conversations: [], unread: {} }))
      .then((d: { conversations: Conversation[]; unread?: Record<string, number> }) => {
        setConvs(d.conversations);
        setUnread(d.unread ?? {});
        const params = new URLSearchParams(window.location.search);
        const wanted = params.get("c");
        if (wanted && d.conversations.some((c) => c.id === wanted)) {
          setActiveId(wanted);
        }
      })
      .catch(() => {});
  }, [account]);

  /* Live events */
  useEffect(() => {
    if (!account) return;
    const socket = getAppSocket();
    if (!socket) return;

    const onDm = (m: DirectMessage) => {
      if (m.convId === activeIdRef.current) {
        setMessages((cur) => (cur.some((x) => x.id === m.id) ? cur : [...cur, m]));
        if (!m.parentId) markRead(m.convId);
        setTypers((cur) => {
          if (!cur[m.authorId]) return cur;
          const next = { ...cur };
          delete next[m.authorId];
          return next;
        });
      } else if (!m.parentId && m.authorId !== account.id) {
        setUnread((cur) => ({ ...cur, [m.convId]: (cur[m.convId] ?? 0) + 1 }));
      }
      if (!m.parentId) {
        setConvs((cur) =>
          [...cur]
            .map((c) =>
              c.id === m.convId
                ? {
                    ...c,
                    lastTs: m.ts,
                    lastPreview: `${m.authorName}: ${(m.text || "Attachment").slice(0, 80)}`,
                  }
                : c
            )
            .sort((a, b) => b.lastTs - a.lastTs)
        );
      }
    };
    const onUpdate = (m: DirectMessage) => {
      if (m.convId !== activeIdRef.current) return;
      setMessages((cur) => cur.map((x) => (x.id === m.id ? m : x)));
    };
    const onConv = (c: Conversation) => setConvs((cur) => [c, ...cur.filter((x) => x.id !== c.id)]);
    const onReact = (p: { convId: string; messageId: string; reactions: Record<string, string[]> }) => {
      if (p.convId !== activeIdRef.current) return;
      setMessages((cur) =>
        cur.map((m) => (m.id === p.messageId ? { ...m, reactions: p.reactions } : m))
      );
    };
    const onTyping = (p: { convId: string; userId: string; name: string }) => {
      if (p.convId !== activeIdRef.current) return;
      setTypers((cur) => ({ ...cur, [p.userId]: p.name }));
      clearTimeout(typerTimers.current[p.userId]);
      typerTimers.current[p.userId] = setTimeout(() => {
        setTypers((cur) => {
          const next = { ...cur };
          delete next[p.userId];
          return next;
        });
      }, 3200);
    };
    const onPresence = (p: { userId: string; online: boolean; busy?: boolean }) => {
      setPeople((cur) =>
        cur.map((x) =>
          x.id === p.userId ? { ...x, online: p.online, busy: p.busy ?? x.busy ?? false } : x
        )
      );
    };
    const onProfile = (p: {
      userId: string;
      name: string;
      title: string;
      status: PersonWithPresence["status"];
      statusText: string;
      avatarUrl: string | null;
    }) => {
      setPeople((cur) =>
        cur.map((x) =>
          x.id === p.userId
            ? { ...x, name: p.name, status: p.status, statusText: p.statusText, avatarUrl: p.avatarUrl }
            : x
        )
      );
      // Conversations snapshot names — patch the local copies so DM titles follow.
      setConvs((cur) =>
        cur.map((c) =>
          c.memberIds.includes(p.userId)
            ? { ...c, memberNames: { ...c.memberNames, [p.userId]: p.name } }
            : c
        )
      );
    };

    socket.on("dm:new", onDm);
    socket.on("dm:update", onUpdate);
    socket.on("conv:new", onConv);
    socket.on("dm:react", onReact);
    socket.on("dm:typing", onTyping);
    socket.on("org:presence", onPresence);
    socket.on("org:profile", onProfile);
    return () => {
      socket.off("dm:new", onDm);
      socket.off("dm:update", onUpdate);
      socket.off("conv:new", onConv);
      socket.off("dm:react", onReact);
      socket.off("dm:typing", onTyping);
      socket.off("org:presence", onPresence);
      socket.off("org:profile", onProfile);
      for (const t of Object.values(typerTimers.current)) clearTimeout(t);
      typerTimers.current = {};
    };
  }, [account, markRead]);

  /* Load the thread when a conversation is selected — newest page only.
     Older history is fetched lazily as the user scrolls up. */
  useEffect(() => {
    if (!activeId) return;
    setMessages([]);
    setHasMore(false);
    setLoadingOlder(false);
    loadingOlderRef.current = false;
    historyReadyRef.current = false;
    suppressLoadOlderRef.current = true;
    setThreadFor(null);
    setTypers({});
    setEditingId(null);
    let cancelled = false;
    fetch(`${SOCKET_URL}/api/conversations/${activeId}/messages?limit=50`, {
      headers: authHeaders(),
    })
      .then((r) => (r.ok ? r.json() : { messages: [], hasMore: false }))
      .then((d: { messages: DirectMessage[]; hasMore?: boolean }) => {
        if (cancelled) return;
        initialJumpRef.current = true;
        setMessages(d.messages);
        setHasMore(!!d.hasMore);
        markRead(activeId);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeId, markRead]);

  /** Fetch the previous page when the user deliberately scrolls near the top. */
  const loadOlder = useCallback(async () => {
    const el = scrollRef.current;
    if (
      !historyReadyRef.current ||
      suppressLoadOlderRef.current ||
      loadingOlderRef.current ||
      !activeId ||
      !hasMore ||
      !el
    ) {
      return;
    }
    const oldest = messages.find((m) => !m.parentId);
    if (!oldest) return;
    loadingOlderRef.current = true;
    suppressLoadOlderRef.current = true;
    setLoadingOlder(true);
    try {
      const r = await fetch(
        `${SOCKET_URL}/api/conversations/${activeId}/messages?limit=50&before=${oldest.ts}`,
        { headers: authHeaders() }
      );
      if (!r.ok) throw new Error();
      const d = (await r.json()) as { messages: DirectMessage[]; hasMore?: boolean };
      prependAnchorRef.current = { height: el.scrollHeight, top: el.scrollTop };
      setMessages((cur) => {
        const seen = new Set(cur.map((m) => m.id));
        const older = d.messages.filter((m) => !seen.has(m.id));
        return older.length ? [...older, ...cur] : cur;
      });
      setHasMore(!!d.hasMore);
    } catch {
      prependAnchorRef.current = null;
      suppressLoadOlderRef.current = false;
    } finally {
      loadingOlderRef.current = false;
      setLoadingOlder(false);
    }
  }, [activeId, hasMore, messages]);

  const onHistoryScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el || el.scrollTop > 120) return;
    void loadOlder();
  }, [loadOlder]);

  const topLevel = useMemo(
    () => messages.filter((m) => !m.parentId && (!m.deleted || m.replyCount > 0)),
    [messages]
  );
  const threadParent = threadFor ? (messages.find((m) => m.id === threadFor) ?? null) : null;
  const threadReplies = useMemo(
    () => messages.filter((m) => m.parentId === threadFor && !m.deleted),
    [messages, threadFor]
  );

  /* Scroll management — runs before paint so the user never sees a jump:
     - conversation opened: land directly on the newest message (no animation)
     - older page prepended: keep the viewport anchored where it was
     - new message appended: follow only if already reading near the bottom */
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (prependAnchorRef.current) {
      const { height, top } = prependAnchorRef.current;
      prependAnchorRef.current = null;
      el.scrollTop = el.scrollHeight - height + top;
      suppressLoadOlderRef.current = false;
      return;
    }
    if (initialJumpRef.current) {
      initialJumpRef.current = false;
      el.scrollTop = el.scrollHeight;
      historyReadyRef.current = true;
      suppressLoadOlderRef.current = false;
      return;
    }
    const last = topLevel[topLevel.length - 1];
    const mine = !!last && last.authorId === account?.id;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 320;
    if (mine || nearBottom) el.scrollTop = el.scrollHeight;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only length changes matter
  }, [topLevel.length, activeId]);

  /* Global message search (debounced) */
  useEffect(() => {
    const q = searchQ.trim();
    if (q.length < 2) {
      setSearchHits(null);
      return;
    }
    const t = setTimeout(() => {
      fetch(`${SOCKET_URL}/api/messages/search?q=${encodeURIComponent(q)}`, {
        headers: authHeaders(),
      })
        .then((r) => (r.ok ? r.json() : { results: [] }))
        .then((d: { results: SearchHit[] }) => setSearchHits(d.results))
        .catch(() => {});
    }, 250);
    return () => clearTimeout(t);
  }, [searchQ]);

  const loadChannels = useCallback(() => {
    fetch(`${SOCKET_URL}/api/channels`, { headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : { channels: [] }))
      .then((d: { channels: ChannelInfo[] }) => setChannels(d.channels))
      .catch(() => {});
  }, []);

  const joinChannel = useCallback(async (channelId: string) => {
    try {
      const res = await fetch(`${SOCKET_URL}/api/conversations/${channelId}/join`, {
        method: "POST",
        headers: authHeaders(),
      });
      const data = (await res.json()) as { conversation?: Conversation; error?: string };
      if (!res.ok || !data.conversation) throw new Error(data.error ?? "Could not join");
      setConvs((cur) =>
        cur.some((c) => c.id === channelId) ? cur : [data.conversation!, ...cur]
      );
      setActiveId(channelId);
      setBrowserOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not join channel");
    }
  }, []);

  const leaveConv = useCallback(async () => {
    if (!active || active.kind === "dm") return;
    if (!window.confirm(`Leave ${active.kind === "channel" ? `#${active.name}` : active.name}?`)) return;
    await fetch(`${SOCKET_URL}/api/conversations/${active.id}/leave`, {
      method: "POST",
      headers: authHeaders(),
    }).catch(() => {});
    setConvs((cur) => cur.filter((c) => c.id !== active.id));
    setActiveId(null);
  }, [active]);

  const createChannel = useCallback(async () => {
    const name = chanName.trim().toLowerCase();
    if (!name) return;
    setError(null);
    try {
      const res = await fetch(`${SOCKET_URL}/api/conversations`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ kind: "channel", name, topic: chanTopic.trim() }),
      });
      const data = (await res.json()) as { conversation?: Conversation; error?: string };
      if (!res.ok || !data.conversation) throw new Error(data.error ?? "Could not create channel");
      setConvs((cur) => [data.conversation!, ...cur]);
      setActiveId(data.conversation.id);
      setChanName("");
      setChanTopic("");
      setBrowserOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create channel");
    }
  }, [chanName, chanTopic]);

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

  /* Deep link ?dm=<userId> — e.g. the "Send message" button on a profile card. */
  useEffect(() => {
    if (!account) return;
    const dm = new URLSearchParams(window.location.search).get("dm");
    if (dm && dm !== account.id) void openDm(dm);
  }, [account, openDm]);

  const createGroup = useCallback(async () => {
    if (!groupName.trim() || groupPick.size === 0) return;
    setError(null);
    try {
      const res = await fetch(`${SOCKET_URL}/api/conversations`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ kind: "group", name: groupName.trim(), memberIds: [...groupPick] }),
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

  const emitTyping = useCallback(() => {
    if (!activeId) return;
    const now = Date.now();
    if (now - typingSentAt.current < 2000) return;
    typingSentAt.current = now;
    getAppSocket()?.emit("dm:typing", { convId: activeId });
  }, [activeId]);

  /** Slash commands: `/task Title` creates a card, `/meet Title` schedules a meeting. */
  const send = useCallback(
    (parentId: string | null = null) => {
      const text = (parentId ? threadDraft : draft).trim();
      if (!text || !activeId) return;

      if (!parentId && text.toLowerCase().startsWith("/task ")) {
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

      // `/meet [Title]` opens the meeting composer: instant or scheduled,
      // duration, and who to invite — nothing is sent until it's confirmed.
      if (!parentId && (text.toLowerCase() === "/meet" || text.toLowerCase().startsWith("/meet "))) {
        const title = text.slice(5).trim();
        setDraft("");
        setInviteQuery("");
        setMeetDraft({
          title,
          mode: "instant",
          when: nextSlotLocal(),
          duration: 30,
          invitees: new Set(
            (active?.memberIds ?? []).filter((id) => id !== account?.id)
          ),
        });
        return;
      }

      getAppSocket()?.emit("dm:send", { convId: activeId, text, parentId });
      if (parentId) setThreadDraft("");
      else setDraft("");
      setEmojiOpen(false);
    },
    [draft, threadDraft, activeId, active, account]
  );

  /** Confirm the /meet composer: start an instant room or schedule an event. */
  const launchMeeting = useCallback(async () => {
    if (!meetDraft || !activeId) return;
    const title = meetDraft.title.trim() || "Meeting";
    const invitees = [...meetDraft.invitees];
    setError(null);
    try {
      if (meetDraft.mode === "instant") {
        const res = await fetch(`${SOCKET_URL}/api/meetings`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeaders() },
          body: JSON.stringify({ title, inviteIds: invitees }),
        });
        const d = (await res.json()) as { meeting?: { code: string }; error?: string };
        if (!res.ok || !d.meeting) throw new Error(d.error ?? "Could not create the meeting");
        getAppSocket()?.emit("dm:send", {
          convId: activeId,
          text: `${title} — starting now · ${window.location.origin}/meet/${d.meeting.code}`,
        });
        setMeetDraft(null);
        window.open(`/meet/${d.meeting.code}`, "_blank");
        return;
      }
      const startTs = new Date(meetDraft.when).getTime();
      if (!Number.isFinite(startTs)) throw new Error("Pick a valid date and time");
      const res = await fetch(`${SOCKET_URL}/api/events`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({
          title,
          startTs,
          durationMin: meetDraft.duration,
          participantIds: invitees,
          conversationId: activeId,
        }),
      });
      const d = (await res.json()) as {
        event?: { startTs: number; meetingCode?: string | null };
        error?: string;
      };
      if (!res.ok || !d.event) throw new Error(d.error ?? "Could not schedule the meeting");
      const when = new Date(d.event.startTs).toLocaleString(undefined, {
        weekday: "short",
        hour: "numeric",
        minute: "2-digit",
      });
      const link = d.event.meetingCode
        ? ` · ${window.location.origin}/meet/${d.event.meetingCode}`
        : "";
      getAppSocket()?.emit("dm:send", {
        convId: activeId,
        text: `${title} — ${when} · ${meetDraft.duration} min${link}`,
      });
      setMeetDraft(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create the meeting");
    }
  }, [meetDraft, activeId]);

  const commitEdit = useCallback(() => {
    const text = editDraft.trim();
    if (!editingId || !activeId) return;
    if (text) getAppSocket()?.emit("dm:edit", { convId: activeId, messageId: editingId, text });
    setEditingId(null);
    setEditDraft("");
  }, [editingId, editDraft, activeId]);

  const deleteMessage = useCallback(
    (messageId: string) => {
      if (!activeId) return;
      if (!window.confirm("Delete this message?")) return;
      getAppSocket()?.emit("dm:delete", { convId: activeId, messageId });
    },
    [activeId]
  );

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

  const personOf = (id: string) => people.find((p) => p.id === id);

  /** Freshest display name we know: my account > live directory > conversation snapshot. */
  const nameOf = (id: string, fallback?: string) =>
    id === account?.id ? account.name : (personOf(id)?.name ?? fallback ?? "someone");

  const avatarOf = (id: string) =>
    id === account?.id ? account.avatarUrl : (personOf(id)?.avatarUrl ?? null);

  const convTitle = (c: Conversation) =>
    c.kind === "dm"
      ? (c.memberIds
          .filter((id) => id !== account?.id)
          .map((id) => nameOf(id, c.memberNames[id]))[0] ?? "Direct message")
      : c.name;

  const dmPeer = (c: Conversation) => c.memberIds.find((id) => id !== account?.id) ?? c.id;
  const isPersonOnline = (id: string) => personOf(id)?.online === true;
  const isPersonBusy = (id: string) => personOf(id)?.busy === true;
  /** Presence dot class: in-a-meeting wins, then the user's chosen availability. */
  const dotCls = (id: string) => {
    if (isPersonBusy(id)) return "presence-dot busy";
    if (!isPersonOnline(id)) return "presence-dot";
    const status = personOf(id)?.status ?? "active";
    return status === "active" ? "presence-dot on" : `presence-dot on st-${status}`;
  };

  const STATUS_WORD: Record<string, string> = {
    active: "Active",
    away: "Away",
    busy: "Busy",
    dnd: "Do not disturb",
  };

  /** Slack-style hover text: availability + custom status message. */
  const personTip = (id: string) => {
    if (id === account?.id) return `${account.name} (you)`;
    const p = personOf(id);
    if (!p) return nameOf(id);
    const availability = p.busy
      ? "In a meeting"
      : p.online
        ? STATUS_WORD[p.status ?? "active"]
        : "Offline";
    return `${p.name} · ${availability}${p.statusText ? ` — ${p.statusText}` : ""}`;
  };

  const memberNamesOf = active ? Object.values(active.memberNames) : [];
  const typerNames = Object.values(typers);

  /* ── Message row (shared by main stream and thread pane) ── */
  function MessageRow({
    m,
    compact,
    inThread,
  }: {
    m: DirectMessage;
    compact: boolean;
    inThread: boolean;
  }) {
    const mine = m.authorId === account?.id;
    const reactions = Object.entries(m.reactions ?? {});
    const isImage = m.attachment?.mime.startsWith("image/") ?? false;
    const chip = m.text.startsWith("✅ Task created")
      ? "task"
      : m.text.includes("/meet/") || m.text.startsWith("📅 ")
        ? "event"
        : null;
    const mentionsMe =
      account && m.text.toLowerCase().includes(`@${account.name.toLowerCase()}`);

    if (m.deleted) {
      return (
        <div className={compact ? "dm-row compact" : "dm-row"}>
          {!compact && <span className="dm-avatar-spacer" />}
          {compact && <span className="dm-hover-time" />}
          <div className="dm-bubble">
            <p className="dm-deleted">This message was deleted</p>
            {!inThread && m.replyCount > 0 && (
              <button className="thread-link" onClick={() => setThreadFor(m.id)}>
                <MessageSquare size={12} /> {m.replyCount} {m.replyCount === 1 ? "reply" : "replies"}
              </button>
            )}
          </div>
        </div>
      );
    }

    return (
      <div className={`dm-row${compact ? " compact" : ""}${mentionsMe ? " mentioned" : ""}`}>
        {compact ? (
          <span className="dm-hover-time">{clockTime(m.ts)}</span>
        ) : (
          <button
            className="avatar-btn dm-avatar-btn"
            onClick={() => setProfileFor(m.authorId)}
            title={personTip(m.authorId)}
            aria-label={`View ${nameOf(m.authorId, m.authorName)}'s profile`}
          >
            <Avatar
              id={m.authorId}
              name={nameOf(m.authorId, m.authorName)}
              avatarUrl={avatarOf(m.authorId)}
            />
          </button>
        )}
        <div className="dm-bubble">
          {!compact && (
            <span className="dm-head">
              <button
                className="dm-author author-btn"
                onClick={() => setProfileFor(m.authorId)}
                title={personTip(m.authorId)}
              >
                {mine ? "You" : nameOf(m.authorId, m.authorName)}
              </button>
              <span className="dm-time">{clockTime(m.ts)}</span>
            </span>
          )}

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
                <span className="dm-file-icon"><Paperclip size={16} /></span>
                <span className="dm-file-meta">
                  <span className="dm-file-name">{m.attachment.name}</span>
                  <span className="dm-file-size">{fmtSize(m.attachment.size)}</span>
                </span>
              </a>
            ))}

          {editingId === m.id ? (
            <div className="dm-edit">
              <textarea
                value={editDraft}
                rows={2}
                maxLength={500}
                autoFocus
                onChange={(e) => setEditDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    commitEdit();
                  }
                  if (e.key === "Escape") setEditingId(null);
                }}
                aria-label="Edit message"
              />
              <div className="dm-edit-actions">
                <button className="btn-primary sm" onClick={commitEdit}>Save</button>
                <button className="btn-secondary sm" onClick={() => setEditingId(null)}>Cancel</button>
              </div>
            </div>
          ) : (
            m.text && (
              <div className={chip ? `dm-text dm-chip-msg ${chip}` : "dm-text"}>
                {renderMessage(m.text, memberNamesOf)}
                {m.editedAt && <span className="dm-edited">(edited)</span>}
              </div>
            )
          )}

          {reactions.length > 0 && (
            <div className="dm-reactions">
              {reactions.map(([emoji, userIds]) => (
                <button
                  key={emoji}
                  className={account && userIds.includes(account.id) ? "react-chip mine" : "react-chip"}
                  onClick={() => react(m.id, emoji)}
                  title={userIds.map((id) => active?.memberNames[id] ?? "someone").join(", ")}
                >
                  {emoji} {userIds.length}
                </button>
              ))}
            </div>
          )}

          {!inThread && m.replyCount > 0 && (
            <button
              className="thread-link"
              onClick={() => {
                setThreadFor(m.id);
                setDetailsOpen(false);
              }}
            >
                <MessageSquare size={12} /> {m.replyCount} {m.replyCount === 1 ? "reply" : "replies"}{" "}
                <span>View thread →</span>
            </button>
          )}

          {/* Hover toolbar */}
          <div className="dm-actions">
            <button onClick={() => setReactFor(reactFor === m.id ? null : m.id)} title="Add reaction">
              <SmilePlus size={15} />
            </button>
            {!inThread && (
              <button
                onClick={() => {
                  setThreadFor(m.id);
                  setDetailsOpen(false);
                }}
                title="Reply in thread"
              >
                <MessageSquare size={15} />
              </button>
            )}
            {mine && (
              <button
                onClick={() => {
                  setEditingId(m.id);
                  setEditDraft(m.text);
                }}
                title="Edit message"
              >
                <Pencil size={15} />
              </button>
            )}
            {mine && (
              <button onClick={() => deleteMessage(m.id)} title="Delete message">
                <Trash2 size={15} />
              </button>
            )}
          </div>
          {reactFor === m.id && (
            <div className="react-picker">
              {QUICK_REACTIONS.map((e) => (
                <button key={e} onClick={() => react(m.id, e)}>
                  {e}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (!loading && !account) {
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
            <h2>Messages are for signed-in users</h2>
            <p className="muted-note">
              Sign in to message people in your organization and create channels.
            </p>
            <Link className="btn-primary" style={{ textAlign: "center", marginTop: 16 }} href="/login?next=/messages">
              Sign in
            </Link>
          </div>
        </main>
      </div>
    );
  }

  if (!account) {
    return <AppSkeleton page="chat" />;
  }

  const channelConvs = convs.filter((c) => c.kind === "channel");
  const groupConvs = convs.filter((c) => c.kind === "group");
  const dmConvs = convs.filter((c) => c.kind === "dm");
  const starredConvs = convs.filter((c) => starred.has(c.id));
  const totalUnread = Object.values(unread).reduce((a, b) => a + b, 0);

  /** One sidebar row, shared by Starred / Channels / DMs sections. */
  const convRow = (c: Conversation) => {
    const isActive = view === "conv" && c.id === activeId;
    return (
      <li key={c.id}>
        <button
          className={`conv-item${c.kind === "channel" ? " channel" : ""}${isActive ? " active" : ""}${unread[c.id] ? " unread" : ""}`}
          onClick={() => openConv(c.id)}
          title={c.kind === "dm" ? personTip(dmPeer(c)) : undefined}
        >
          {c.kind === "dm" ? (
            <span className="presence-wrap side-avatar">
              <Avatar id={dmPeer(c)} name={convTitle(c)} avatarUrl={avatarOf(dmPeer(c))} />
              <span className={dotCls(dmPeer(c))} />
            </span>
          ) : (
            <span className="channel-hash">{c.kind === "channel" ? "#" : <Users size={13} />}</span>
          )}
          <span className="conv-name">{convTitle(c)}</span>
          {c.kind === "dm" && personOf(dmPeer(c))?.statusText && (
            <span className="conv-status-text">{personOf(dmPeer(c))!.statusText}</span>
          )}
          {(unread[c.id] ?? 0) > 0 && <span className="unread-badge">{unread[c.id]}</span>}
        </button>
      </li>
    );
  };

  return (
    <div className="shell">
      <SideRail active="messages" account={account} onLogout={logout} />
      <main
        className={`messages-wrap shell-main${view !== "conv" || active ? " pane-thread" : ""}`}
      >
        <aside className="msg-side slack-side">
          <div className="ws-head">
            <div className="ws-id">
              <strong className="ws-name">{org ? org.split(".")[0] : "…"}</strong>
              <span
                className="ws-me"
                title={account.statusText ? `You — ${account.statusText}` : "You"}
              >
                <span className="ws-me-avatar">
                  <Avatar id={account.id} name={account.name} avatarUrl={account.avatarUrl} />
                </span>
                <span className="presence-dot on inline" /> {account.name}
              </span>
            </div>
            <button
              className={groupMode ? "compose-btn active" : "compose-btn"}
              onClick={() => {
                setGroupMode((v) => !v);
                setBrowserOpen(false);
              }}
              title="New group chat"
              aria-label="New group chat"
            >
              <SquarePen size={15} />
            </button>
          </div>

          <div className="msg-side-scroll">
          {/* Global message search */}
          <div className="msg-search">
            <input
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder={`Search ${org ? org.split(".")[0] : "workspace"}…`}
              aria-label="Search messages"
            />
            {searchHits !== null && (
              <div className="msg-search-results">
                {searchHits.length === 0 && <p className="muted-note">No messages found.</p>}
                {searchHits.map((h) => (
                  <button
                    key={h.message.id}
                    className="msg-search-hit"
                    onClick={() => {
                      openConv(h.convId);
                      setSearchQ("");
                    }}
                  >
                    <span className="hit-conv">
                      {h.convName} · {h.message.authorName}
                    </span>
                    <span className="hit-text">{h.message.text.slice(0, 90)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Slack-style views */}
          <nav className="side-views">
            <button
              className={view === "unread" ? "side-view active" : "side-view"}
              onClick={() => setView("unread")}
            >
              <span className="sv-icon"><Inbox size={14} /></span> All unread
              {Object.values(unread).reduce((a, b) => a + b, 0) > 0 && (
                <span className="unread-badge">
                  {Object.values(unread).reduce((a, b) => a + b, 0)}
                </span>
              )}
            </button>
            <button
              className={view === "threads" ? "side-view active" : "side-view"}
              onClick={() => setView("threads")}
            >
              <span className="sv-icon"><MessagesSquare size={14} /></span> Threads
            </button>
            <button
              className={view === "mentions" ? "side-view active" : "side-view"}
              onClick={() => setView("mentions")}
            >
              <span className="sv-icon"><AtSign size={14} /></span> Mentions & reactions
            </button>
          </nav>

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

          {starredConvs.length > 0 && (
            <>
              <div className="msg-side-head">
                <h3><Star size={12} /> Starred</h3>
              </div>
              <ul className="conv-list">{starredConvs.map(convRow)}</ul>
            </>
          )}

          <div className="msg-side-head">
            <h3>Channels</h3>
            <button
              className="side-add"
              title="Browse & create channels"
              aria-label="Browse channels"
              onClick={() => {
                setBrowserOpen((v) => !v);
                setGroupMode(false);
                if (!browserOpen) loadChannels();
              }}
            >
              +
            </button>
          </div>

          {browserOpen && (
            <div className="channel-browser">
              <div className="row">
                <input
                  value={chanName}
                  maxLength={40}
                  placeholder="new-channel-name"
                  onChange={(e) => setChanName(e.target.value.toLowerCase().replace(/\s+/g, "-"))}
                  aria-label="New channel name"
                />
                <button className="btn-primary sm" onClick={createChannel} disabled={!chanName.trim()}>
                  Create
                </button>
              </div>
              <input
                value={chanTopic}
                maxLength={140}
                placeholder="Topic (optional)"
                onChange={(e) => setChanTopic(e.target.value)}
                aria-label="Channel topic"
              />
              {channels.filter((c) => !c.joined).length > 0 && (
                <>
                  <p className="muted-note" style={{ marginTop: 4 }}>Channels you can join</p>
                  {channels
                    .filter((c) => !c.joined)
                    .map((c) => (
                      <button key={c.id} className="channel-join-row" onClick={() => joinChannel(c.id)}>
                        <span className="channel-hash">#</span>
                        <span className="conv-text">
                          <span className="conv-name">{c.name}</span>
                          <span className="conv-preview">
                            {c.members} member{c.members === 1 ? "" : "s"}
                            {c.topic ? ` · ${c.topic}` : ""}
                          </span>
                        </span>
                        <span className="conv-msg-cta">Join</span>
                      </button>
                    ))}
                </>
              )}
            </div>
          )}

          <ul className="conv-list">
            {channelConvs.map(convRow)}
            {channelConvs.length === 0 && (
              <p className="muted-note" style={{ padding: "0 12px" }}>
                No channels yet — click + to browse or create one.
              </p>
            )}
          </ul>

          <div className="msg-side-head">
            <h3>Group chats</h3>
            <button
              className="side-add"
              title="New group chat"
              aria-label="New group chat"
              onClick={() => {
                setGroupMode((v) => !v);
                setBrowserOpen(false);
              }}
            >
              +
            </button>
          </div>
          <ul className="conv-list">
            {groupConvs.map(convRow)}
            {groupConvs.length === 0 && (
              <p className="muted-note" style={{ padding: "0 12px" }}>
                Click + to start a group chat.
              </p>
            )}
          </ul>

          <div className="msg-side-head">
            <h3>Direct messages</h3>
            <button
              className="side-add"
              title="New direct message"
              aria-label="New direct message"
              onClick={() => setPeopleOpen((v) => !v)}
            >
              +
            </button>
          </div>
          <ul className="conv-list">
            {dmConvs.map(convRow)}
            {dmConvs.length === 0 && (
              <p className="muted-note" style={{ padding: "0 12px" }}>
                Click + to message a teammate.
              </p>
            )}
          </ul>

          {peopleOpen && (
            <>
              <div className="msg-side-head">
                <h3>People in @{org || "…"}</h3>
              </div>
              <ul className="people-list">
                {people.map((p) => (
                  <li key={p.id}>
                    <button
                      className="conv-item"
                      onClick={() => {
                        openDm(p.id);
                        setPeopleOpen(false);
                      }}
                      title={personTip(p.id)}
                    >
                      <span className="presence-wrap">
                        <Avatar id={p.id} name={p.name} avatarUrl={p.avatarUrl} />
                        <span className={dotCls(p.id)} />
                      </span>
                      <span className="conv-text">
                        <span className="conv-name">{p.name}</span>
                        <span className="conv-preview">
                          {p.busy
                            ? "In a meeting"
                            : p.statusText ||
                              (p.online ? STATUS_WORD[p.status ?? "active"] : p.email)}
                        </span>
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
            </>
          )}
          {error && <p className="form-error" style={{ padding: "0 12px" }}>{error}</p>}
          </div>
        </aside>

        <section className="msg-thread">
          {view === "unread" ? (
            <div className="view-page">
              <div className="msg-thread-head">
                <button
                  className="msg-back"
                  onClick={() => { setView("conv"); setActiveId(null); }}
                  aria-label="Back to conversations"
                >
                  <ChevronLeft size={18} />
                </button>
                <strong>All unread</strong>
                <span className="thread-head-spacer" />
                <span className="muted-note">{totalUnread} unread</span>
              </div>
              <div className="view-scroll">
                {unreadGroups === null && <div style={{ padding: 16 }}><SkRows rows={4} avatar /></div>}
                {unreadGroups?.length === 0 && (
                  <p className="view-empty">🎉 You're all caught up. No unread messages.</p>
                )}
                {unreadGroups?.map((g) => (
                  <div className="view-group" key={g.convId}>
                    <button className="view-group-head" onClick={() => openConv(g.convId)}>
                      <strong>{g.kind === "channel" ? `# ${g.convName}` : g.convName}</strong>
                      <span className="conv-msg-cta">Open →</span>
                    </button>
                    {g.messages.map((m) => (
                      <button key={m.id} className="view-hit" onClick={() => openConv(g.convId)}>
                        <span className="hit-conv">
                          {m.authorName} · {clockTime(m.ts)}
                        </span>
                        <span className="hit-text">{m.text.slice(0, 140) || "(attachment)"}</span>
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          ) : view === "threads" ? (
            <div className="view-page">
              <div className="msg-thread-head">
                <button
                  className="msg-back"
                  onClick={() => { setView("conv"); setActiveId(null); }}
                  aria-label="Back to conversations"
                >
                  <ChevronLeft size={18} />
                </button>
                <strong>Threads</strong>
                <span className="thread-head-spacer" />
                <span className="muted-note">Conversations you're part of</span>
              </div>
              <div className="view-scroll">
                {threadDigests === null && <div style={{ padding: 16 }}><SkRows rows={4} avatar /></div>}
                {threadDigests?.length === 0 && (
                  <p className="view-empty">No threads yet — reply to any message to start one.</p>
                )}
                {threadDigests?.map((t) => (
                  <div className="view-group" key={t.parent.id}>
                    <button
                      className="view-group-head"
                      onClick={() => {
                        openConv(t.convId);
                        setThreadFor(t.parent.id);
                        setDetailsOpen(false);
                      }}
                    >
                      <strong>{t.convName}</strong>
                      <span className="conv-msg-cta">View thread →</span>
                    </button>
                    <div className="view-hit static">
                      <span className="hit-conv">
                        {t.parent.authorName} · {clockTime(t.parent.ts)}
                      </span>
                      <span className="hit-text">{t.parent.deleted ? "(deleted)" : t.parent.text.slice(0, 140)}</span>
                    </div>
                    {t.replies.map((r) => (
                      <div key={r.id} className="view-hit static reply">
                        <span className="hit-conv">
                          ↳ {r.authorName} · {clockTime(r.ts)}
                        </span>
                        <span className="hit-text">{r.text.slice(0, 140)}</span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          ) : view === "mentions" ? (
            <div className="view-page">
              <div className="msg-thread-head">
                <button
                  className="msg-back"
                  onClick={() => { setView("conv"); setActiveId(null); }}
                  aria-label="Back to conversations"
                >
                  <ChevronLeft size={18} />
                </button>
                <strong>Mentions & reactions</strong>
                <span className="thread-head-spacer" />
                <span className="muted-note">Where people need you</span>
              </div>
              <div className="view-scroll">
                {mentionItems === null && <div style={{ padding: 16 }}><SkRows rows={4} avatar /></div>}
                {mentionItems?.length === 0 && (
                  <p className="view-empty">No mentions or reactions yet.</p>
                )}
                {mentionItems?.map((it, i) => (
                  <button
                    key={`${it.message.id}-${it.emoji ?? "m"}-${i}`}
                    className="view-hit card"
                    onClick={() => openConv(it.convId)}
                  >
                    <span className="hit-conv">
                      {it.kind === "mention"
                        ? `@ ${it.message.authorName} mentioned you in ${it.convName}`
                        : `${it.emoji} ${(it.by ?? []).join(", ")} reacted in ${it.convName}`}
                      {" · "}
                      {clockTime(it.ts)}
                    </span>
                    <span className="hit-text">{it.message.text.slice(0, 140)}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : !active ? (
            <div className="msg-empty">
              <p>Select a channel or DM, or message someone from your organization.</p>
              <p className="muted-note">
                Organizations are email domains — everyone @{org || "your domain"} can talk here.
              </p>
            </div>
          ) : (
            <>
              <div className="msg-thread-head">
                <button
                  className="msg-back"
                  onClick={() => setActiveId(null)}
                  aria-label="Back to conversations"
                >
                  <ChevronLeft size={18} />
                </button>
                <div className="thread-head-id">
                  <strong>
                    {active.kind === "channel" ? `# ${active.name}` : convTitle(active)}
                  </strong>
                  <button
                    className={starred.has(active.id) ? "star-btn on" : "star-btn"}
                    onClick={() => toggleStar(active.id)}
                    title={starred.has(active.id) ? "Remove from starred" : "Add to starred"}
                    aria-label="Star conversation"
                  >
                    <Star size={15} fill={starred.has(active.id) ? "currentColor" : "none"} />
                  </button>
                  {active.kind === "dm" && (
                    <span
                      className={
                        isPersonBusy(dmPeer(active))
                          ? "presence-note busy"
                          : isPersonOnline(dmPeer(active))
                            ? "presence-note on"
                            : "presence-note"
                      }
                    >
                      {isPersonBusy(dmPeer(active)) ? (
                        <>
                          <Video size={12} /> In a meeting
                        </>
                      ) : isPersonOnline(dmPeer(active)) ? (
                        "● Active now"
                      ) : (
                        "○ Away"
                      )}
                    </span>
                  )}
                  {active.kind !== "dm" && (
                    <span
                      className="muted-note"
                      title={active.memberIds.map((id) => active.memberNames[id]).join(", ")}
                    >
                      {active.memberIds.length} member{active.memberIds.length === 1 ? "" : "s"}
                      {active.topic ? ` · ${active.topic}` : ""}
                    </span>
                  )}
                </div>
                <span className="thread-head-spacer" />
                {active.kind === "dm" && (
                  <button
                    className="icon-btn"
                    onClick={() => setProfileFor(dmPeer(active))}
                    title="View profile"
                    aria-label="View profile"
                  >
                    <UserRound size={16} />
                  </button>
                )}
                <button
                  className={detailsOpen ? "icon-btn active" : "icon-btn"}
                  onClick={() => {
                    setDetailsOpen((v) => !v);
                    setThreadFor(null);
                  }}
                  title="Conversation details"
                  aria-label="Conversation details"
                >
                  <Info size={16} />
                </button>
              </div>

              <div className={threadFor || detailsOpen ? "msg-body with-thread" : "msg-body"}>
                <div
                  className="msg-scroll"
                  ref={scrollRef}
                  onScroll={onHistoryScroll}
                >
                  {loadingOlder && (
                    <div className="older-pill" role="status">
                      <span className="spinner sm" /> Loading earlier messages…
                    </div>
                  )}
                  {!loadingOlder && hasMore && (
                    <button className="older-pill dim" onClick={() => void loadOlder()}>
                      Show earlier messages
                    </button>
                  )}
                  {topLevel.map((m, i) => {
                    const prev = topLevel[i - 1];
                    const newDay = !prev || dayLabel(prev.ts) !== dayLabel(m.ts);
                    const compact =
                      !newDay &&
                      !!prev &&
                      prev.authorId === m.authorId &&
                      !prev.deleted &&
                      m.ts - prev.ts < GROUP_WINDOW_MS;
                    return (
                      <div key={m.id}>
                        {newDay && (
                          <div className="day-divider">
                            <span>{dayLabel(m.ts)}</span>
                          </div>
                        )}
                        {MessageRow({ m, compact, inThread: false })}
                      </div>
                    );
                  })}
                  {typerNames.length > 0 && (
                    <p className="typing-note">
                      {typerNames.slice(0, 2).join(", ")}
                      {typerNames.length > 2 ? ` and ${typerNames.length - 2} more` : ""}{" "}
                      {typerNames.length === 1 ? "is" : "are"} typing…
                    </p>
                  )}
                  <div ref={endRef} />
                </div>

                {/* Details pane — Slack's channel/DM info sidebar */}
                {detailsOpen && !threadFor && (
                  <aside className="thread-pane details-pane">
                    <div className="thread-pane-head">
                      <strong>Details</strong>
                      <button className="icon-btn sm" onClick={() => setDetailsOpen(false)} aria-label="Close details">
                        ×
                      </button>
                    </div>
                    <div className="thread-pane-scroll">
                      <div className="details-block">
                        <h4>{active.kind === "channel" ? `# ${active.name}` : convTitle(active)}</h4>
                        {active.kind !== "dm" && (
                          <p className="details-topic">
                            <span className="details-label">Topic</span>
                            {active.topic || "No topic set"}
                          </p>
                        )}
                        <p className="details-topic">
                          <span className="details-label">Created</span>
                          {new Date(active.createdAt).toLocaleDateString(undefined, {
                            day: "numeric",
                            month: "long",
                            year: "numeric",
                          })}{" "}
                          by {active.memberNames[active.createdBy] ?? "someone"}
                        </p>
                      </div>
                      <div className="details-block">
                        <h4>
                          Members <span className="muted-note">{active.memberIds.length}</span>
                        </h4>
                        <ul className="details-members">
                          {active.memberIds.map((id) => (
                            <li key={id}>
                              <button
                                className="member-row-btn"
                                onClick={() => setProfileFor(id)}
                                title={personTip(id)}
                              >
                                <span className="presence-wrap">
                                  <Avatar
                                    id={id}
                                    name={nameOf(id, active.memberNames[id])}
                                    avatarUrl={avatarOf(id)}
                                  />
                                  <span
                                    className={id === account.id ? "presence-dot on" : dotCls(id)}
                                  />
                                </span>
                                <span>
                                  {nameOf(id, active.memberNames[id])}
                                  {id === account.id ? " (you)" : ""}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div className="details-block actions">
                        <button
                          className={starred.has(active.id) ? "btn-secondary sm" : "btn-secondary sm"}
                          onClick={() => toggleStar(active.id)}
                        >
                          <Star size={13} fill={starred.has(active.id) ? "currentColor" : "none"} />{" "}
                          {starred.has(active.id) ? "Starred" : "Star"}
                        </button>
                        {active.kind !== "dm" && (
                          <button className="btn-danger sm" onClick={leaveConv}>
                            Leave {active.kind === "channel" ? "channel" : "group"}
                          </button>
                        )}
                      </div>
                    </div>
                  </aside>
                )}

                {/* Thread pane */}
                {threadFor && threadParent && (
                  <aside className="thread-pane">
                    <div className="thread-pane-head">
                      <strong>Thread</strong>
                      <button className="icon-btn sm" onClick={() => setThreadFor(null)} aria-label="Close thread">
                        ×
                      </button>
                    </div>
                    <div className="thread-pane-scroll">
                      {MessageRow({ m: threadParent, compact: false, inThread: true })}
                      {threadReplies.length > 0 && (
                        <div className="thread-sep">
                          <span>
                            {threadReplies.length} {threadReplies.length === 1 ? "reply" : "replies"}
                          </span>
                        </div>
                      )}
                      {threadReplies.map((m, i) => {
                        const prev = threadReplies[i - 1];
                        const compact =
                          !!prev && prev.authorId === m.authorId && m.ts - prev.ts < GROUP_WINDOW_MS;
                        return (
                          <div key={m.id}>{MessageRow({ m, compact, inThread: true })}</div>
                        );
                      })}
                    </div>
                    <div className="thread-pane-compose">
                      <input
                        value={threadDraft}
                        maxLength={500}
                        placeholder="Reply in thread…"
                        onChange={(e) => setThreadDraft(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && send(threadFor)}
                        aria-label="Thread reply"
                      />
                      <button className="btn-primary sm" onClick={() => send(threadFor)} disabled={!threadDraft.trim()}>
                        Send
                      </button>
                    </div>
                  </aside>
                )}
              </div>

              {meetDraft && (
                <div className="meet-composer" role="dialog" aria-label="Set up a meeting">
                  <div className="meet-composer-head">
                    <span className="meet-composer-title">
                      <Video size={15} /> Set up a meeting
                    </span>
                    <button
                      className="icon-btn"
                      onClick={() => setMeetDraft(null)}
                      aria-label="Close meeting composer"
                    >
                      <X size={15} />
                    </button>
                  </div>
                  <div className="meet-composer-row">
                    <input
                      className="meet-composer-name"
                      value={meetDraft.title}
                      maxLength={80}
                      placeholder="Meeting title"
                      onChange={(e) => setMeetDraft({ ...meetDraft, title: e.target.value })}
                      aria-label="Meeting title"
                    />
                    <div className="meet-mode-toggle" role="tablist">
                      <button
                        className={meetDraft.mode === "instant" ? "on" : ""}
                        onClick={() => setMeetDraft({ ...meetDraft, mode: "instant" })}
                      >
                        <Video size={13} /> Instant
                      </button>
                      <button
                        className={meetDraft.mode === "scheduled" ? "on" : ""}
                        onClick={() => setMeetDraft({ ...meetDraft, mode: "scheduled" })}
                      >
                        <Calendar size={13} /> Schedule
                      </button>
                    </div>
                  </div>
                  <div className="meet-composer-row">
                    {meetDraft.mode === "scheduled" && (
                      <input
                        type="datetime-local"
                        value={meetDraft.when}
                        onChange={(e) => setMeetDraft({ ...meetDraft, when: e.target.value })}
                        aria-label="Meeting date and time"
                      />
                    )}
                    <select
                      value={meetDraft.duration}
                      onChange={(e) => setMeetDraft({ ...meetDraft, duration: Number(e.target.value) })}
                      aria-label="Duration"
                    >
                      {[15, 30, 45, 60, 90].map((n) => (
                        <option key={n} value={n}>
                          {n} min
                        </option>
                      ))}
                    </select>
                  </div>
                  {active.memberIds.filter((id) => id !== account?.id).length > 0 && (
                    <div className="meet-composer-invitees">
                      <span className="meet-composer-label">
                        <Users size={13} /> Invite
                      </span>
                      {active.memberIds.filter((id) => id !== account?.id).length > 6 && (
                        <div className="people-search meet-invite-search">
                          <Search size={12} />
                          <input
                            value={inviteQuery}
                            onChange={(e) => setInviteQuery(e.target.value)}
                            placeholder="Search people…"
                            aria-label="Search people to invite"
                          />
                        </div>
                      )}
                      {active.memberIds
                        .filter((id) => id !== account?.id)
                        .filter((id) => {
                          const q = inviteQuery.trim().toLowerCase();
                          if (!q) return true;
                          // Keep already-picked people visible while filtering
                          if (meetDraft.invitees.has(id)) return true;
                          return (active.memberNames[id] ?? "").toLowerCase().includes(q);
                        })
                        .map((id) => {
                          const on = meetDraft.invitees.has(id);
                          return (
                            <button
                              key={id}
                              className={`invitee-chip ${on ? "on" : ""}`}
                              onClick={() => {
                                const next = new Set(meetDraft.invitees);
                                if (on) next.delete(id);
                                else next.add(id);
                                setMeetDraft({ ...meetDraft, invitees: next });
                              }}
                            >
                              {active.memberNames[id] ?? "Unknown"}
                            </button>
                          );
                        })}
                    </div>
                  )}
                  <div className="meet-composer-actions">
                    <button className="btn-primary sm" onClick={() => void launchMeeting()}>
                      {meetDraft.mode === "instant" ? "Start meeting" : "Schedule meeting"}
                    </button>
                    <button className="btn-secondary sm" onClick={() => setMeetDraft(null)}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {taskDraft && (
                <div className="task-confirm">
                  <span className="task-confirm-label">
                    <CheckSquare size={14} /> Create task <strong>“{taskDraft}”</strong> in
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

              <div className="msg-compose slack">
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
                <div className="compose-box">
                  <div className="compose-toolbar">
                    <button onClick={() => wrapSelection("*")} title="Bold (*text*)" aria-label="Bold">
                      <Bold size={14} />
                    </button>
                    <button onClick={() => wrapSelection("_")} title="Italic (_text_)" aria-label="Italic">
                      <Italic size={14} />
                    </button>
                    <button
                      onClick={() => wrapSelection("~")}
                      title="Strikethrough (~text~)"
                      aria-label="Strikethrough"
                    >
                      <Strikethrough size={14} />
                    </button>
                    <button onClick={() => wrapSelection("`")} title="Inline code (`code`)" aria-label="Inline code">
                      <Code size={14} />
                    </button>
                    <button onClick={() => wrapSelection("```\n", "\n```")} title="Code block" aria-label="Code block">
                      <Braces size={14} />
                    </button>
                    <button onClick={() => wrapSelection("> ", "")} title="Quote" aria-label="Quote">
                      <Quote size={14} />
                    </button>
                    <span className="compose-toolbar-sep" />
                    <button
                      onClick={() => {
                        wrapSelection("@", "");
                        setMentionQ("");
                        setMentionIdx(0);
                      }}
                      title="Mention someone"
                      aria-label="Mention someone"
                    >
                      <AtSign size={14} />
                    </button>
                    <button
                      onClick={() => setEmojiOpen((v) => !v)}
                      title="Emoji"
                      aria-label="Emoji picker"
                    >
                      <Smile size={14} />
                    </button>
                    <button
                      onClick={() => {
                        setInviteQuery("");
                        setMeetDraft({
                          title: "",
                          mode: "instant",
                          when: nextSlotLocal(),
                          duration: 30,
                          invitees: new Set(active.memberIds.filter((id) => id !== account?.id)),
                        });
                      }}
                      title="Start or schedule a meeting (/meet)"
                      aria-label="Start or schedule a meeting"
                    >
                      <Video size={14} />
                    </button>
                    <button
                      onClick={() => fileRef.current?.click()}
                      disabled={uploading}
                      title="Attach a file (max 8 MB)"
                      aria-label="Attach a file"
                    >
                      {uploading ? "…" : <Paperclip size={14} />}
                    </button>
                  </div>
                  <textarea
                    ref={composerRef}
                    value={draft}
                    rows={1}
                    maxLength={500}
                    placeholder={`Message ${active.kind === "dm" ? convTitle(active) : `#${active.name}`}`}
                    onChange={(e) => {
                      setDraft(e.target.value);
                      detectMention(e.target.value, e.target.selectionStart ?? e.target.value.length);
                      emitTyping();
                    }}
                    onKeyDown={(e) => {
                      if (mentionQ !== null && mentionCandidates.length > 0) {
                        if (e.key === "ArrowDown") {
                          e.preventDefault();
                          setMentionIdx((i) => (i + 1) % mentionCandidates.length);
                          return;
                        }
                        if (e.key === "ArrowUp") {
                          e.preventDefault();
                          setMentionIdx((i) => (i - 1 + mentionCandidates.length) % mentionCandidates.length);
                          return;
                        }
                        if (e.key === "Enter" || e.key === "Tab") {
                          e.preventDefault();
                          insertMention(mentionCandidates[mentionIdx]!.name);
                          return;
                        }
                        if (e.key === "Escape") {
                          setMentionQ(null);
                          return;
                        }
                      }
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        send();
                      }
                    }}
                    onBlur={() => setTimeout(() => setMentionQ(null), 150)}
                    aria-label="Message text"
                  />
                  <div className="compose-foot">
                    <span className="compose-hint">
                      <strong>Enter</strong> to send · <strong>Shift+Enter</strong> for a new line ·
                      /task /meet
                    </span>
                    <button className="btn-primary sm" onClick={() => send()} disabled={!draft.trim()}>
                      Send <Send size={13} />
                    </button>
                  </div>
                </div>
                {emojiOpen && (
                  <div className="emoji-pop" role="menu">
                    {EMOJIS.map((e) => (
                      <button key={e} onClick={() => setDraft((d) => d + e)} aria-label={`Emoji ${e}`}>
                        {e}
                      </button>
                    ))}
                  </div>
                )}

                {mentionQ !== null && mentionCandidates.length > 0 && (
                  <div className="mention-pop" role="listbox" aria-label="Mention someone">
                    {mentionCandidates.map((m, i) => (
                      <button
                        key={m.id}
                        className={i === mentionIdx ? "mention-opt active" : "mention-opt"}
                        role="option"
                        aria-selected={i === mentionIdx}
                        onMouseEnter={() => setMentionIdx(i)}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          insertMention(m.name);
                        }}
                      >
                        {m.id.startsWith("@") ? (
                          <span className="mention-at-icon"><AtSign size={14} /></span>
                        ) : (
                          <span className="presence-wrap">
                            <span className="assignee-avatar sm" style={{ background: colorForId(m.id) }}>
                              {initials(m.name)}
                            </span>
                            <span className={dotCls(m.id)} />
                          </span>
                        )}
                        <span className="mention-opt-name">{m.name}</span>
                        {m.id === "@channel" && (
                          <span className="muted-note">Notify everyone here</span>
                        )}
                        {m.id === "@here" && (
                          <span className="muted-note">Notify active members</span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </main>

      {profileFor && (
        <ProfileCard
          userId={profileFor}
          selfId={account.id}
          onClose={() => setProfileFor(null)}
          onMessage={(id) => void openDm(id)}
        />
      )}
    </div>
  );
}
