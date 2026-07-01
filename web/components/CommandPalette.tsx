"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Board } from "@liveboard/shared";

export interface PaletteAction {
  id: string;
  label: string;
  hint?: string;
  run: () => void;
}

interface Item {
  kind: "card" | "action";
  id: string;
  label: string;
  hint?: string;
  run: () => void;
}

/** Simple fuzzy score: exact > prefix > word-start > substring > none. */
function score(query: string, text: string): number {
  const t = text.toLowerCase();
  const q = query.toLowerCase();
  if (t === q) return 4;
  if (t.startsWith(q)) return 3;
  if (t.split(/\s+/).some((w) => w.startsWith(q))) return 2;
  if (t.includes(q)) return 1;
  return 0;
}

export function CommandPalette({
  board,
  actions,
  onOpenCard,
  onClose,
}: {
  board: Board | null;
  actions: PaletteAction[];
  onOpenCard: (cardId: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => inputRef.current?.focus(), []);

  const items = useMemo<Item[]>(() => {
    const q = query.trim();
    const columnOf = new Map<string, string>();
    if (board)
      for (const col of board.columns)
        for (const cid of col.cardIds) columnOf.set(cid, col.title);

    const cardItems: Item[] = board
      ? Object.values(board.cards)
          .map((card) => ({
            card,
            s: q
              ? Math.max(
                  score(q, card.title),
                  ...card.labels.map((l) => score(q, l)),
                  score(q, card.description.slice(0, 200))
                )
              : 0,
          }))
          .filter(({ s }) => !q || s > 0)
          .sort((a, b) => b.s - a.s)
          .slice(0, q ? 8 : 5)
          .map(({ card }) => ({
            kind: "card" as const,
            id: card.id,
            label: card.title,
            hint: columnOf.get(card.id) ?? "",
            run: () => onOpenCard(card.id),
          }))
      : [];

    const actionItems: Item[] = actions
      .map((a) => ({ a, s: q ? score(q, a.label) : 0 }))
      .filter(({ s }) => !q || s > 0)
      .sort((x, y) => y.s - x.s)
      .map(({ a }) => ({ kind: "action" as const, ...a }));

    return [...cardItems, ...actionItems];
  }, [board, actions, query, onOpenCard]);

  useEffect(() => setSelected(0), [query]);
  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-idx="${selected}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  const pick = (item: Item) => {
    item.run();
    onClose();
  };

  return (
    <div className="modal-backdrop palette-backdrop" onClick={onClose}>
      <div className="palette" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Command palette">
        <input
          ref={inputRef}
          className="palette-input"
          value={query}
          placeholder="Search cards or type a command…"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setSelected((s) => Math.min(s + 1, items.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setSelected((s) => Math.max(s - 1, 0));
            } else if (e.key === "Enter" && items[selected]) {
              e.preventDefault();
              pick(items[selected]);
            } else if (e.key === "Escape") {
              onClose();
            }
          }}
          aria-label="Command palette search"
        />
        <div className="palette-list" ref={listRef}>
          {items.length === 0 && <p className="muted-note">No matches.</p>}
          {items.map((item, i) => (
            <button
              key={`${item.kind}-${item.id}`}
              data-idx={i}
              className={i === selected ? "palette-item active" : "palette-item"}
              onMouseEnter={() => setSelected(i)}
              onClick={() => pick(item)}
            >
              <span className="palette-kind">{item.kind === "card" ? "▧" : "⌘"}</span>
              <span className="palette-label">{item.label}</span>
              {item.hint && <span className="palette-hint">{item.hint}</span>}
            </button>
          ))}
        </div>
        <div className="palette-foot">
          <span>↑↓ navigate</span>
          <span>↵ select</span>
          <span>esc close</span>
        </div>
      </div>
    </div>
  );
}
