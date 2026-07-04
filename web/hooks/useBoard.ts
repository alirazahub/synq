"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  ActivityEntry,
  Board,
  BoardRole,
  CardPatch,
  ChatMessage,
  CursorPosition,
  LinkAccess,
  ServerError,
  User,
} from "@liveboard/shared";
import { createSocket, type AppSocket } from "../lib/socket";
import { getIdentity } from "../lib/identity";
import { getToken } from "../lib/auth";
import { rememberBoard } from "../lib/recent-boards";

export type ConnectionState = "connecting" | "connected" | "reconnecting";

export interface BoardApi {
  board: Board | null;
  people: User[];
  others: User[];
  cursors: Record<string, { x: number; y: number }>;
  /** socketId -> cardId currently open by that user */
  cardFocus: Record<string, string>;
  /** names of people typing in chat right now */
  typers: string[];
  connection: ConnectionState;
  selfId: string | null;
  role: BoardRole;
  canEdit: boolean;
  canUndo: boolean;
  canRedo: boolean;
  chat: ChatMessage[];
  error: ServerError | null;
  accessDenied: ServerError | null;
  dismissError: () => void;
  sendCursor: (x: number, y: number) => void;
  sendChat: (text: string) => void;
  sendTyping: () => void;
  focusCard: (cardId: string | null) => void;
  addChecklistItem: (cardId: string, text: string) => void;
  toggleChecklistItem: (cardId: string, itemId: string) => void;
  removeChecklistItem: (cardId: string, itemId: string) => void;
  setWipLimit: (columnId: string, limit: number | null) => void;
  renameBoard: (name: string) => void;
  createCard: (columnId: string, title: string) => void;
  updateCard: (cardId: string, patch: Partial<CardPatch>) => void;
  moveCard: (cardId: string, from: string, to: string, index: number) => void;
  deleteCard: (cardId: string) => void;
  commentOnCard: (cardId: string, text: string) => void;
  assignCard: (cardId: string, userId: string) => void;
  unassignCard: (cardId: string, userId: string) => void;
  setCardLock: (cardId: string, locked: boolean) => void;
  createColumn: (title: string) => void;
  renameColumn: (columnId: string, title: string) => void;
  moveColumn: (columnId: string, index: number) => void;
  deleteColumn: (columnId: string) => void;
  setMemberRole: (userId: string, role: "editor" | "viewer") => void;
  removeMember: (userId: string) => void;
  setLinkAccess: (access: LinkAccess) => void;
  undo: () => void;
  redo: () => void;
}

const ACCESS_ERROR_CODES = new Set(["forbidden", "not_found", "removed"]);

export function useBoard(boardId: string): BoardApi {
  const [board, setBoard] = useState<Board | null>(null);
  const [people, setPeople] = useState<User[]>([]);
  const [cursors, setCursors] = useState<Record<string, { x: number; y: number }>>({});
  const [connection, setConnection] = useState<ConnectionState>("connecting");
  const [selfId, setSelfId] = useState<string | null>(null);
  const [meta, setMeta] = useState<{ canUndo: boolean; canRedo: boolean; role: BoardRole }>({
    canUndo: false,
    canRedo: false,
    role: "viewer",
  });
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [cardFocus, setCardFocus] = useState<Record<string, string>>({});
  const [typers, setTypers] = useState<Record<string, { name: string; ts: number }>>({});
  const [error, setError] = useState<ServerError | null>(null);
  const [accessDenied, setAccessDenied] = useState<ServerError | null>(null);
  const socketRef = useRef<AppSocket | null>(null);
  const typingTimers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    const user = getIdentity();
    const socket = createSocket(getToken());
    socketRef.current = socket;

    const join = () => socket.emit("board:join", { boardId, user });

    socket.on("connect", () => {
      setConnection("connected");
      setSelfId(socket.id ?? null);
      join(); // also runs on every reconnect → automatic state resync
    });
    socket.on("disconnect", () => {
      setConnection("reconnecting");
      setCursors({});
    });
    socket.on("board:state", (b) => {
      setBoard(b);
      setAccessDenied(null);
      rememberBoard(b.id, b.name);
    });
    socket.on("board:meta", setMeta);
    socket.on("presence:update", (users) => {
      setPeople(users);
      // Prune focus entries of sockets that left the board
      const ids = new Set(users.map((u) => u.id));
      setCardFocus((f) => Object.fromEntries(Object.entries(f).filter(([id]) => ids.has(id))));
    });
    socket.on("chat:history", setChat);
    socket.on("chat:new", (msg) => setChat((c) => [...c.slice(-199), msg]));
    socket.on("chat:typing", ({ id, name }) => {
      setTypers((t) => ({ ...t, [id]: { name, ts: Date.now() } }));
      const timer = setTimeout(
        () =>
          setTypers((t) => {
            if (!t[id] || Date.now() - t[id].ts < 2400) return t;
            const next = { ...t };
            delete next[id];
            return next;
          }),
        2500
      );
      typingTimers.current.push(timer);
    });
    socket.on("card:focus", ({ id, cardId }) =>
      setCardFocus((f) => {
        const next = { ...f };
        if (cardId) next[id] = cardId;
        else delete next[id];
        return next;
      })
    );
    socket.on("cursor:move", ({ id, x, y }: CursorPosition) =>
      setCursors((c) => ({ ...c, [id]: { x, y } }))
    );
    socket.on("cursor:leave", ({ id }) =>
      setCursors((c) => {
        const next = { ...c };
        delete next[id];
        return next;
      })
    );
    socket.on("server:error", (err) => {
      if (ACCESS_ERROR_CODES.has(err.code)) setAccessDenied(err);
      else setError(err);
    });

    return () => {
      for (const t of typingTimers.current) clearTimeout(t);
      typingTimers.current = [];
      socket.disconnect();
      socketRef.current = null;
    };
  }, [boardId]);

  // Cursor broadcasting throttled to ~30fps
  const lastSend = useRef(0);
  const sendCursor = useCallback((x: number, y: number) => {
    const now = performance.now();
    if (now - lastSend.current < 33) return;
    lastSend.current = now;
    socketRef.current?.emit("cursor:move", {
      x: Math.min(1, Math.max(0, x)),
      y: Math.min(1, Math.max(0, y)),
    });
  }, []);

  const others = useMemo(() => people.filter((p) => p.id !== selfId), [people, selfId]);
  const sock = () => socketRef.current;

  /**
   * Optimistic card move: apply locally before the server round-trip so drags
   * feel instant. The server echo (authoritative full state) lands ~1 RTT later
   * and silently confirms or corrects the local guess.
   */
  const optimisticMoveCard = useCallback(
    (cardId: string, from: string, to: string, index: number) => {
      setBoard((b) => {
        if (!b) return b;
        const columns = b.columns.map((c) => ({ ...c, cardIds: [...c.cardIds] }));
        const src = columns.find((c) => c.id === from);
        const dst = columns.find((c) => c.id === to);
        if (!src || !dst || !src.cardIds.includes(cardId)) return b;
        src.cardIds = src.cardIds.filter((id) => id !== cardId);
        dst.cardIds.splice(Math.min(index, dst.cardIds.length), 0, cardId);
        return { ...b, columns };
      });
      sock()?.emit("card:move", { cardId, from, to, index });
    },
    []
  );

  const optimisticMoveColumn = useCallback((columnId: string, index: number) => {
    setBoard((b) => {
      if (!b) return b;
      const columns = [...b.columns];
      const pos = columns.findIndex((c) => c.id === columnId);
      if (pos === -1) return b;
      const [col] = columns.splice(pos, 1);
      columns.splice(Math.min(index, columns.length), 0, col!);
      return { ...b, columns };
    });
    sock()?.emit("column:move", { columnId, index });
  }, []);

  const typersList = useMemo(
    () => Object.values(typers).map((t) => t.name),
    [typers]
  );

  return {
    board,
    people,
    others,
    cursors,
    cardFocus,
    typers: typersList,
    connection,
    selfId,
    role: meta.role,
    canEdit: meta.role === "owner" || meta.role === "editor",
    canUndo: meta.canUndo,
    canRedo: meta.canRedo,
    chat,
    error,
    accessDenied,
    dismissError: useCallback(() => setError(null), []),
    sendCursor,
    sendChat: useCallback((text: string) => sock()?.emit("chat:send", { text }), []),
    sendTyping: useCallback(() => sock()?.emit("chat:typing"), []),
    focusCard: useCallback((cardId: string | null) => sock()?.emit("card:focus", { cardId }), []),
    addChecklistItem: useCallback(
      (cardId: string, text: string) => sock()?.emit("checklist:add", { cardId, text }),
      []
    ),
    toggleChecklistItem: useCallback(
      (cardId: string, itemId: string) => sock()?.emit("checklist:toggle", { cardId, itemId }),
      []
    ),
    removeChecklistItem: useCallback(
      (cardId: string, itemId: string) => sock()?.emit("checklist:remove", { cardId, itemId }),
      []
    ),
    setWipLimit: useCallback(
      (columnId: string, limit: number | null) => sock()?.emit("column:set-wip", { columnId, limit }),
      []
    ),
    renameBoard: useCallback((name: string) => sock()?.emit("board:rename", { name }), []),
    createCard: useCallback(
      (columnId: string, title: string) => sock()?.emit("card:create", { columnId, title }),
      []
    ),
    updateCard: useCallback(
      (cardId: string, patch: Partial<CardPatch>) => sock()?.emit("card:update", { cardId, patch }),
      []
    ),
    moveCard: optimisticMoveCard,
    deleteCard: useCallback((cardId: string) => sock()?.emit("card:delete", { cardId }), []),
    commentOnCard: useCallback(
      (cardId: string, text: string) => sock()?.emit("card:comment", { cardId, text }),
      []
    ),
    assignCard: useCallback(
      (cardId: string, userId: string) => sock()?.emit("card:assign", { cardId, userId }),
      []
    ),
    unassignCard: useCallback(
      (cardId: string, userId: string) => sock()?.emit("card:unassign", { cardId, userId }),
      []
    ),
    setCardLock: useCallback(
      (cardId: string, locked: boolean) => sock()?.emit("card:set-lock", { cardId, locked }),
      []
    ),
    createColumn: useCallback((title: string) => sock()?.emit("column:create", { title }), []),
    renameColumn: useCallback(
      (columnId: string, title: string) => sock()?.emit("column:rename", { columnId, title }),
      []
    ),
    moveColumn: optimisticMoveColumn,
    deleteColumn: useCallback((columnId: string) => sock()?.emit("column:delete", { columnId }), []),
    setMemberRole: useCallback(
      (userId: string, role: "editor" | "viewer") => sock()?.emit("member:set-role", { userId, role }),
      []
    ),
    removeMember: useCallback((userId: string) => sock()?.emit("member:remove", { userId }), []),
    setLinkAccess: useCallback(
      (access: LinkAccess) => sock()?.emit("board:set-link-access", { access }),
      []
    ),
    undo: useCallback(() => sock()?.emit("board:undo"), []),
    redo: useCallback(() => sock()?.emit("board:redo"), []),
  };
}

export type { ActivityEntry };
