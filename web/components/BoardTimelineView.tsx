"use client";
import { useMemo } from "react";
import type { Board } from "@liveboard/shared";

const DAY_MS = 86_400_000;

/** Gantt-style view: each card with a due date becomes a bar from creation to due. */
export function BoardTimelineView({
  board,
  matches,
  filtering,
  onOpenCard,
}: {
  board: Board;
  matches: (cardId: string) => boolean;
  filtering: boolean;
  onOpenCard: (cardId: string) => void;
}) {
  const { rows, start, end, undatedCount } = useMemo(() => {
    const dated: { id: string; title: string; color: string; from: number; to: number; col: string; overdue: boolean }[] = [];
    let undated = 0;
    for (const col of board.columns) {
      for (const id of col.cardIds) {
        const card = board.cards[id];
        if (!card || (filtering && !matches(id))) continue;
        if (card.dueDate === null) {
          undated += 1;
          continue;
        }
        const from = Math.min(card.createdAt, card.dueDate - DAY_MS / 2);
        dated.push({
          id,
          title: card.title,
          color: card.color,
          from,
          to: card.dueDate,
          col: col.title,
          overdue: card.dueDate < Date.now(),
        });
      }
    }
    dated.sort((a, b) => a.to - b.to);
    const now = Date.now();
    const min = Math.min(now, ...dated.map((d) => d.from));
    const max = Math.max(now, ...dated.map((d) => d.to));
    return {
      rows: dated,
      start: min - DAY_MS,
      end: max + DAY_MS,
      undatedCount: undated,
    };
  }, [board, matches, filtering]);

  const span = Math.max(DAY_MS, end - start);
  const pct = (ts: number) => `${(((ts - start) / span) * 100).toFixed(2)}%`;
  const fmt = (ts: number) =>
    new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" });

  if (rows.length === 0) {
    return (
      <div className="timeline-view empty">
        <p className="muted-note">
          No cards with due dates{filtering ? " match the current filters" : ""} — set a due date
          on a card and it will appear here as a bar.
        </p>
      </div>
    );
  }

  return (
    <div className="timeline-view">
      <div className="tl-scale">
        <span>{fmt(start)}</span>
        <span>{fmt(start + span / 2)}</span>
        <span>{fmt(end)}</span>
      </div>
      <div className="tl-rows">
        <span className="tl-today" style={{ left: pct(Date.now()) }} title="Today" />
        {rows.map((r) => (
          <button key={r.id} className="tl-row" onClick={() => onOpenCard(r.id)}>
            <span className="tl-label" title={`${r.title} — ${r.col}`}>
              {r.title}
            </span>
            <span className="tl-track">
              <span
                className={r.overdue ? "tl-bar overdue" : "tl-bar"}
                data-color={r.color}
                style={{
                  left: pct(r.from),
                  width: `calc(${pct(r.to)} - ${pct(r.from)})`,
                }}
              />
              <span className="tl-due" style={{ left: pct(r.to) }}>
                {fmt(r.to)}
              </span>
            </span>
          </button>
        ))}
      </div>
      {undatedCount > 0 && (
        <p className="muted-note tl-note">
          {undatedCount} card{undatedCount === 1 ? "" : "s"} without a due date not shown.
        </p>
      )}
    </div>
  );
}
