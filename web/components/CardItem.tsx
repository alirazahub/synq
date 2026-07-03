"use client";
import type { BoardMember, Card } from "@liveboard/shared";
import { CheckSquare, Lock, MessageSquare } from "lucide-react";
import { colorForId, formatDueDate, initials, isOverdue } from "../lib/format";

const PRIORITY_LABEL: Record<Card["priority"], string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
};

export function CardItem({
  card,
  dimmed,
  canEdit,
  members,
  viewers,
  onOpen,
  onDelete,
  onDragStart,
  onDragEnd,
}: {
  card: Card;
  dimmed: boolean;
  /** whether *this specific card* may be modified by the current user */
  canEdit: boolean;
  /** userId -> board member, to resolve assignee names */
  members: Record<string, BoardMember>;
  /** other users who have this card open right now */
  viewers: { name: string; color: string }[];
  onOpen: () => void;
  onDelete: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  const checkDone = card.checklist.filter((i) => i.done).length;
  return (
    <article
      className={[
        "card",
        dimmed ? "dimmed" : "",
        viewers.length > 0 ? "being-viewed" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      style={{ "--card-color": `var(--${card.color})` } as React.CSSProperties}
      draggable={canEdit}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={onOpen}
      tabIndex={0}
      onKeyDown={(e) => e.key === "Enter" && onOpen()}
      aria-label={`Card: ${card.title}`}
    >
      {(card.priority !== "medium" || card.labels.length > 0 || card.locked) && (
        <div className="card-chips">
          {card.locked && (
            <span className="card-lock" title="Locked — only assignees or the owner can edit">
              <Lock size={11} />
            </span>
          )}
          {card.priority !== "medium" && (
            <span className={`badge prio-${card.priority}`} title={`Priority: ${card.priority}`}>
              {PRIORITY_LABEL[card.priority]}
            </span>
          )}
          {card.labels.map((l) => (
            <span key={l} className="label-chip">
              {l}
            </span>
          ))}
        </div>
      )}

      <div className="card-title">{card.title}</div>

      {viewers.length > 0 && (
        <span
          className="viewer-dot"
          style={{ background: viewers[0]!.color }}
          title={`${viewers.map((v) => v.name).join(", ")} viewing`}
        />
      )}

      {card.checklist.length > 0 && (
        <div className="check-progress mini" title={`${checkDone}/${card.checklist.length} done`}>
          <div
            className="check-progress-bar"
            style={{ width: `${(checkDone / card.checklist.length) * 100}%` }}
          />
        </div>
      )}

      {(card.dueDate || card.comments.length > 0 || card.checklist.length > 0 || card.assignees.length > 0) && (
        <div className="card-foot">
          {card.dueDate && (
            <span className={isOverdue(card.dueDate) ? "due overdue" : "due"}>
              {formatDueDate(card.dueDate)}
            </span>
          )}
          {card.comments.length > 0 && (
            <span className="comment-count">
              <MessageSquare size={11} /> {card.comments.length}
            </span>
          )}
          {card.checklist.length > 0 && (
            <span className="comment-count">
              <CheckSquare size={11} /> {checkDone}/{card.checklist.length}
            </span>
          )}
          <span className="card-foot-spacer" />
          {card.assignees.length > 0 && (
            <span className="card-assignees">
              {card.assignees.slice(0, 3).map((id) => {
                const name = members[id]?.name ?? "Former member";
                return (
                  <span
                    key={id}
                    className="assignee-avatar sm"
                    style={{ background: colorForId(id) }}
                    title={`Assigned to ${name}`}
                  >
                    {initials(name)}
                  </span>
                );
              })}
              {card.assignees.length > 3 && (
                <span className="assignee-avatar sm more">+{card.assignees.length - 3}</span>
              )}
            </span>
          )}
        </div>
      )}

      {canEdit && (
        <button
          className="del"
          aria-label={`Delete ${card.title}`}
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
        >
          ×
        </button>
      )}
    </article>
  );
}
