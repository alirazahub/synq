"use client";
import { useEffect, useRef, useState } from "react";
import type { ChatMessage } from "@liveboard/shared";
import { timeAgo } from "../lib/format";

export function ChatPanel({
  messages,
  open,
  selfUserId,
  typers,
  onSend,
  onTyping,
  onClose,
}: {
  messages: ChatMessage[];
  open: boolean;
  selfUserId: string | null;
  typers: string[];
  onSend: (text: string) => void;
  onTyping: () => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const lastTyping = useRef(0);

  useEffect(() => {
    if (open) listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages.length, open]);

  const submit = () => {
    const text = draft.trim();
    if (!text) return;
    onSend(text);
    setDraft("");
  };

  return (
    <aside className={open ? "activity chat open" : "activity chat"} aria-label="Board chat">
      <div className="activity-head">
        <h3>Chat</h3>
        <button className="icon-btn" onClick={onClose} aria-label="Close chat">
          ×
        </button>
      </div>

      <div className="chat-list" ref={listRef}>
        {messages.length === 0 && (
          <p className="muted-note">No messages yet — say hi to your collaborators.</p>
        )}
        {messages.map((m) => (
          <div
            key={m.id}
            className={m.userId !== null && m.userId === selfUserId ? "chat-msg own" : "chat-msg"}
          >
            <div className="chat-msg-head">
              <span className="chat-author" style={{ color: m.authorColor }}>
                {m.author}
              </span>
              <span className="chat-time">{timeAgo(m.ts)}</span>
            </div>
            <p>{m.text}</p>
          </div>
        ))}
      </div>

      {typers.length > 0 && (
        <p className="typing-note">
          {typers.slice(0, 3).join(", ")} {typers.length === 1 ? "is" : "are"} typing…
        </p>
      )}

      <div className="chat-input">
        <input
          value={draft}
          maxLength={500}
          placeholder="Message the board…"
          onChange={(e) => {
            setDraft(e.target.value);
            const now = Date.now();
            if (now - lastTyping.current > 1200) {
              lastTyping.current = now;
              onTyping();
            }
          }}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          aria-label="Chat message"
        />
        <button className="btn-secondary sm" onClick={submit}>
          Send
        </button>
      </div>
    </aside>
  );
}
