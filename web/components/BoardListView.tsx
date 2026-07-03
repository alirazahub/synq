"use client";
import { Lock } from "lucide-react";
import type { Board } from "@liveboard/shared";
import { colorForId, initials } from "../lib/format";

/** Spreadsheet-style view of the board: every card as a row, grouped by column. */
export function BoardListView({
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
  return (
    <div className="list-view">
      <div className="list-head list-row">
        <span>Task</span>
        <span>Status</span>
        <span>Assignees</span>
        <span>Priority</span>
        <span>Due</span>
      </div>
      {board.columns.map((col) =>
        col.cardIds
          .filter((id) => (!filtering || matches(id)) && board.cards[id])
          .map((id) => {
            const card = board.cards[id]!;
            const due = card.dueDate;
            const overdue = due !== null && due < Date.now();
            return (
              <button key={id} className="list-row" onClick={() => onOpenCard(id)}>
                <span className="list-title">
                  <span className="list-swatch" data-color={card.color} />
                  {card.title}
                  {card.locked && <Lock size={11} style={{ marginLeft: 5, verticalAlign: -1 }} />}
                </span>
                <span className="list-status">{col.title}</span>
                <span className="list-assignees">
                  {card.assignees.length === 0
                    ? "—"
                    : card.assignees.slice(0, 4).map((uid) => (
                        <span
                          key={uid}
                          className="assignee-avatar"
                          style={{ background: colorForId(uid) }}
                          title={board.members[uid]?.name}
                        >
                          {initials(board.members[uid]?.name ?? "?")}
                        </span>
                      ))}
                </span>
                <span>
                  <span className={`badge prio-badge prio-${card.priority}`}>{card.priority}</span>
                </span>
                <span className={overdue ? "list-due overdue" : "list-due"}>
                  {due === null
                    ? "—"
                    : new Date(due).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                </span>
              </button>
            );
          })
      )}
    </div>
  );
}
