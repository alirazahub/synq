"use client";
import { useRef, useState, type DragEvent } from "react";
import type { Board, Card, Column as ColumnType } from "@liveboard/shared";
import { CardItem } from "./CardItem";

export interface DragPayload {
  cardId: string;
  from: string;
}

export function Column({
  column,
  board,
  matches,
  filtering,
  canEdit,
  canTouchCard,
  cardViewers,
  dragRef,
  index,
  columnCount,
  onMoveCard,
  onOpenCard,
  onDeleteCard,
  onCreateCard,
  onRenameColumn,
  onDeleteColumn,
  onMoveColumn,
  onSetWip,
}: {
  column: ColumnType;
  board: Board;
  matches: (cardId: string) => boolean;
  filtering: boolean;
  canEdit: boolean;
  /** per-card restriction check (locked cards are limited to assignees/owner) */
  canTouchCard: (card: Card) => boolean;
  /** cardId -> viewers currently looking at that card */
  cardViewers: Record<string, { name: string; color: string }[]>;
  dragRef: React.MutableRefObject<DragPayload | null>;
  index: number;
  columnCount: number;
  onMoveCard: (cardId: string, from: string, to: string, index: number) => void;
  onOpenCard: (cardId: string) => void;
  onDeleteCard: (cardId: string) => void;
  onCreateCard: (title: string) => void;
  onRenameColumn: (title: string) => void;
  onDeleteColumn: () => void;
  onMoveColumn: (index: number) => void;
  onSetWip: (limit: number | null) => void;
}) {
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState(column.title);
  const listRef = useRef<HTMLDivElement>(null);

  /** Compute the insertion index from the pointer's Y position over the card list. */
  function indexFromPointer(e: DragEvent): number {
    const list = listRef.current;
    if (!list) return column.cardIds.length;
    const cards = [...list.querySelectorAll<HTMLElement>(".card")];
    for (let i = 0; i < cards.length; i++) {
      const rect = cards[i]!.getBoundingClientRect();
      if (e.clientY < rect.top + rect.height / 2) return i;
    }
    return cards.length;
  }

  function handleDrop(e: DragEvent) {
    e.preventDefault();
    const payload = dragRef.current;
    setDropIndex(null);
    if (!payload) return;
    let target = indexFromPointer(e);
    // Moving within the same column: removing the card first shifts indices down.
    if (payload.from === column.id) {
      const cur = column.cardIds.indexOf(payload.cardId);
      if (cur !== -1 && cur < target) target -= 1;
      if (cur === target) {
        dragRef.current = null;
        return;
      }
    }
    onMoveCard(payload.cardId, payload.from, column.id, target);
    dragRef.current = null;
  }

  function commitRename() {
    setEditing(false);
    const t = titleDraft.trim();
    if (t && t !== column.title) onRenameColumn(t);
    else setTitleDraft(column.title);
  }

  return (
    <section
      className={dropIndex !== null ? "column drop" : "column"}
      onDragOver={(e) => {
        if (!canEdit) return;
        e.preventDefault();
        setDropIndex(indexFromPointer(e));
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropIndex(null);
      }}
      onDrop={handleDrop}
    >
      <header className="col-head">
        {editing && canEdit ? (
          <input
            className="col-title-input"
            value={titleDraft}
            autoFocus
            maxLength={60}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitRename();
              if (e.key === "Escape") {
                setTitleDraft(column.title);
                setEditing(false);
              }
            }}
            aria-label="Column title"
          />
        ) : (
          <h2
            onDoubleClick={() => canEdit && setEditing(true)}
            title={canEdit ? "Double-click to rename" : column.title}
          >
            {column.title}{" "}
            <span
              className={
                column.wipLimit !== null && column.cardIds.length > column.wipLimit
                  ? "count wip-over"
                  : "count"
              }
              title={column.wipLimit !== null ? `WIP limit ${column.wipLimit}` : undefined}
            >
              {column.cardIds.length}
              {column.wipLimit !== null && `/${column.wipLimit}`}
            </span>
          </h2>
        )}
        {canEdit && (
        <div className="col-actions">
          <button
            className="icon-btn sm"
            onClick={() => {
              const answer = window.prompt(
                `WIP limit for "${column.title}" (leave empty for none):`,
                column.wipLimit?.toString() ?? ""
              );
              if (answer === null) return;
              const n = parseInt(answer, 10);
              onSetWip(Number.isFinite(n) && n >= 1 && n <= 50 ? n : null);
            }}
            aria-label={`Set WIP limit for ${column.title}`}
            title="Set WIP limit"
          >
            ◎
          </button>
          <button
            className="icon-btn sm"
            disabled={index === 0}
            onClick={() => onMoveColumn(index - 1)}
            aria-label="Move column left"
            title="Move left"
          >
            ‹
          </button>
          <button
            className="icon-btn sm"
            disabled={index === columnCount - 1}
            onClick={() => onMoveColumn(index + 1)}
            aria-label="Move column right"
            title="Move right"
          >
            ›
          </button>
          <button
            className="icon-btn sm danger"
            onClick={() => {
              if (
                column.cardIds.length === 0 ||
                window.confirm(`Delete "${column.title}" and its ${column.cardIds.length} cards?`)
              )
                onDeleteColumn();
            }}
            aria-label={`Delete column ${column.title}`}
            title="Delete column"
          >
            ×
          </button>
        </div>
        )}
      </header>

      <div className="card-list" ref={listRef}>
        {column.cardIds.map((cid, i) => {
          const card = board.cards[cid];
          if (!card) return null;
          const cardEditable = canEdit && canTouchCard(card);
          return (
            <div key={cid}>
              {dropIndex === i && <div className="drop-line" />}
              <CardItem
                card={card}
                dimmed={filtering && !matches(cid)}
                canEdit={cardEditable}
                members={board.members}
                viewers={cardViewers[cid] ?? []}
                onOpen={() => onOpenCard(cid)}
                onDelete={() => onDeleteCard(cid)}
                onDragStart={() => {
                  if (cardEditable) dragRef.current = { cardId: cid, from: column.id };
                }}
                onDragEnd={() => {
                  dragRef.current = null;
                  setDropIndex(null);
                }}
              />
            </div>
          );
        })}
        {dropIndex === column.cardIds.length && <div className="drop-line" />}
      </div>

      {canEdit && <AddCard onAdd={onCreateCard} />}
    </section>
  );
}

function AddCard({ onAdd }: { onAdd: (title: string) => void }) {
  const [value, setValue] = useState("");
  const submit = () => {
    if (value.trim()) {
      onAdd(value.trim());
      setValue("");
    }
  };
  return (
    <div className="add">
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && submit()}
        placeholder="Add a card"
        maxLength={140}
        aria-label="New card title"
      />
      <button onClick={submit}>Add</button>
    </div>
  );
}
