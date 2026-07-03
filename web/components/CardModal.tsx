"use client";
import { useEffect, useState } from "react";
import { Lock, LockOpen } from "lucide-react";
import type { BoardMember, Card, CardColor, CardPatch, CardPriority } from "@liveboard/shared";
import { colorForId, initials, timeAgo } from "../lib/format";

const COLORS: CardColor[] = ["cyan", "violet", "amber", "rose", "emerald", "slate"];
const PRIORITIES: CardPriority[] = ["low", "medium", "high", "urgent"];

export function CardModal({
  card,
  canEdit,
  isOwner,
  selfUserId,
  members,
  viewers,
  onClose,
  onUpdate,
  onComment,
  onDelete,
  onChecklistAdd,
  onChecklistToggle,
  onChecklistRemove,
  onAssign,
  onUnassign,
  onSetLock,
}: {
  card: Card;
  canEdit: boolean;
  isOwner: boolean;
  /** account id of the current user, null for guests */
  selfUserId: string | null;
  /** userId -> board member, for the assignee picker */
  members: Record<string, BoardMember>;
  /** names of other users currently viewing this card */
  viewers: string[];
  onClose: () => void;
  onUpdate: (patch: Partial<CardPatch>) => void;
  onComment: (text: string) => void;
  onDelete: () => void;
  onChecklistAdd: (text: string) => void;
  onChecklistToggle: (itemId: string) => void;
  onChecklistRemove: (itemId: string) => void;
  onAssign: (userId: string) => void;
  onUnassign: (userId: string) => void;
  onSetLock: (locked: boolean) => void;
}) {
  const [title, setTitle] = useState(card.title);
  const [description, setDescription] = useState(card.description);
  const [labelDraft, setLabelDraft] = useState("");
  const [commentDraft, setCommentDraft] = useState("");
  const [checkDraft, setCheckDraft] = useState("");
  const checkDone = card.checklist.filter((i) => i.done).length;

  const selfAssigned = selfUserId !== null && card.assignees.includes(selfUserId);
  /** Locked cards are editable only by their assignees or the owner (mirrors server rule). */
  const cardEditable = canEdit && (!card.locked || isOwner || selfAssigned);
  const canToggleLock = canEdit && (isOwner || selfAssigned);
  const unassignedMembers = Object.entries(members).filter(
    ([id]) => !card.assignees.includes(id)
  );

  // Keep local drafts in sync when another user edits the same card.
  useEffect(() => setTitle(card.title), [card.title]);
  useEffect(() => setDescription(card.description), [card.description]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const commitTitle = () => {
    const t = title.trim();
    if (t && t !== card.title) onUpdate({ title: t });
    else setTitle(card.title);
  };
  const commitDescription = () => {
    if (description !== card.description) onUpdate({ description });
  };

  const addLabel = () => {
    const l = labelDraft.trim().slice(0, 24);
    if (l && !card.labels.includes(l) && card.labels.length < 8) {
      onUpdate({ labels: [...card.labels, l] });
    }
    setLabelDraft("");
  };

  const submitComment = () => {
    const text = commentDraft.trim();
    if (text) {
      onComment(text);
      setCommentDraft("");
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-label="Card details">
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <input
            className="modal-title"
            value={title}
            maxLength={140}
            readOnly={!cardEditable}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            aria-label="Card title"
          />
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        {card.locked && (
          <p className={cardEditable ? "lock-note mine" : "lock-note"}>
            <Lock size={12} /> Locked to its assignees
            {cardEditable ? " — you can edit" : " — view only for you"}
          </p>
        )}
        {viewers.length > 0 && (
          <p className="viewing-note">
            Also viewing: <strong>{viewers.join(", ")}</strong>
          </p>
        )}

        <div className="modal-grid">
          <div className="modal-main">
            <label className="field-label">Description</label>
            <textarea
              value={description}
              rows={5}
              maxLength={2000}
              readOnly={!cardEditable}
              placeholder={cardEditable ? "Add more detail…" : "No description"}
              onChange={(e) => setDescription(e.target.value)}
              onBlur={commitDescription}
              aria-label="Card description"
            />

            <label className="field-label">
              Checklist{" "}
              {card.checklist.length > 0 && (
                <span className="count">
                  {checkDone}/{card.checklist.length}
                </span>
              )}
            </label>
            {card.checklist.length > 0 && (
              <div className="check-progress">
                <div
                  className="check-progress-bar"
                  style={{ width: `${(checkDone / card.checklist.length) * 100}%` }}
                />
              </div>
            )}
            <div className="checklist">
              {card.checklist.map((item) => (
                <div key={item.id} className={item.done ? "check-item done" : "check-item"}>
                  <input
                    type="checkbox"
                    checked={item.done}
                    disabled={!cardEditable}
                    onChange={() => onChecklistToggle(item.id)}
                    aria-label={item.text}
                  />
                  <span className="check-text">{item.text}</span>
                  {cardEditable && (
                    <button
                      className="icon-btn sm danger"
                      onClick={() => onChecklistRemove(item.id)}
                      aria-label={`Remove ${item.text}`}
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
            </div>
            {cardEditable && (
              <div className="row">
                <input
                  value={checkDraft}
                  maxLength={140}
                  placeholder="Add checklist item + Enter"
                  onChange={(e) => setCheckDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && checkDraft.trim()) {
                      onChecklistAdd(checkDraft.trim());
                      setCheckDraft("");
                    }
                  }}
                  aria-label="New checklist item"
                />
              </div>
            )}

          </div>

          <aside className="modal-side">
            <label className="field-label">Assignees</label>
            <div className="assignee-list">
              {card.assignees.length === 0 && <p className="muted-note">Nobody assigned yet.</p>}
              {card.assignees.map((id) => {
                const name = members[id]?.name ?? "Former member";
                const removable = canEdit && (isOwner || id === selfUserId);
                return (
                  <span key={id} className="assignee-chip">
                    <span className="assignee-avatar" style={{ background: colorForId(id) }}>
                      {initials(name)}
                    </span>
                    {name}
                    {id === selfUserId && <em className="you-tag">you</em>}
                    {removable && (
                      <button onClick={() => onUnassign(id)} aria-label={`Unassign ${name}`}>
                        ×
                      </button>
                    )}
                  </span>
                );
              })}
            </div>
            {canEdit && isOwner && unassignedMembers.length > 0 && (
              <select
                className="assignee-select"
                value=""
                onChange={(e) => e.target.value && onAssign(e.target.value)}
                aria-label="Assign a member"
              >
                <option value="">+ Assign member…</option>
                {unassignedMembers.map(([id, m]) => (
                  <option key={id} value={id}>
                    {m.name} ({m.role})
                  </option>
                ))}
              </select>
            )}
            {canEdit && !isOwner && selfUserId && !selfAssigned && (
              <button className="btn-secondary sm" onClick={() => onAssign(selfUserId)}>
                Assign to me
              </button>
            )}
            {canToggleLock && (card.assignees.length > 0 || card.locked) && (
              <button
                className={card.locked ? "btn-secondary sm lock-on" : "btn-secondary sm"}
                onClick={() => onSetLock(!card.locked)}
                title={
                  card.locked
                    ? "Anyone with edit access will be able to change this card"
                    : "Only assignees and the owner will be able to change this card"
                }
              >
                {card.locked ? <LockOpen size={13} /> : <Lock size={13} />}
                {card.locked ? " Unlock card" : " Lock to assignees"}
              </button>
            )}

            <fieldset className="side-fields" disabled={!cardEditable}>
            <label className="field-label">Priority</label>
            <div className="seg">
              {PRIORITIES.map((p) => (
                <button
                  key={p}
                  className={card.priority === p ? `seg-btn active prio-${p}` : "seg-btn"}
                  onClick={() => onUpdate({ priority: p })}
                >
                  {p}
                </button>
              ))}
            </div>

            <label className="field-label">Due date</label>
            <div className="row">
              <input
                type="date"
                value={card.dueDate ? new Date(card.dueDate).toISOString().slice(0, 10) : ""}
                onChange={(e) =>
                  onUpdate({
                    dueDate: e.target.value ? new Date(e.target.value + "T12:00:00").getTime() : null,
                  })
                }
                aria-label="Due date"
              />
              {card.dueDate && (
                <button className="icon-btn sm" onClick={() => onUpdate({ dueDate: null })} title="Clear">
                  ×
                </button>
              )}
            </div>

            <label className="field-label">Color</label>
            <div className="swatches">
              {COLORS.map((c) => (
                <button
                  key={c}
                  className={card.color === c ? "swatch active" : "swatch"}
                  style={{ background: `var(--${c})` }}
                  onClick={() => onUpdate({ color: c })}
                  aria-label={`Color ${c}`}
                />
              ))}
            </div>

            <label className="field-label">Labels</label>
            <div className="label-list">
              {card.labels.map((l) => (
                <span key={l} className="label-chip">
                  {l}
                  <button
                    onClick={() => onUpdate({ labels: card.labels.filter((x) => x !== l) })}
                    aria-label={`Remove label ${l}`}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <input
              value={labelDraft}
              maxLength={24}
              placeholder="Add label + Enter"
              onChange={(e) => setLabelDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addLabel()}
              aria-label="New label"
            />
            </fieldset>

            <div className="modal-meta">
              <p>Created by {card.createdBy}</p>
              <p>Updated {timeAgo(card.updatedAt)}</p>
            </div>

            {cardEditable && (
              <button className="btn-danger" onClick={onDelete}>
                Delete card
              </button>
            )}
          </aside>

          <aside className="modal-thread">
            <div className="thread-head">
              Thread <span className="count">{card.comments.length}</span>
            </div>
            <div className="thread-scroll">
              {card.comments.length === 0 && (
                <p className="muted-note">No comments yet — discuss this task here.</p>
              )}
              {card.comments.map((c) => (
                <div key={c.id} className="comment">
                  <span
                    className="assignee-avatar"
                    style={{ background: colorForId(c.author) }}
                    aria-hidden
                  >
                    {initials(c.author)}
                  </span>
                  <div className="comment-body">
                    <div className="comment-head">
                      <span className="comment-author">{c.author}</span>
                      <span className="comment-time">{timeAgo(c.createdAt)}</span>
                    </div>
                    <p>{c.text}</p>
                  </div>
                </div>
              ))}
            </div>
            {canEdit && (
              <div className="thread-compose">
                <input
                  value={commentDraft}
                  maxLength={500}
                  placeholder="Reply in thread…"
                  onChange={(e) => setCommentDraft(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && submitComment()}
                  aria-label="New comment"
                />
                <button className="btn-primary sm" onClick={submitComment}>
                  Send
                </button>
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
