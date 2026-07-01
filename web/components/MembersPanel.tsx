"use client";
import { useState } from "react";
import type { Board, LinkAccess, User } from "@liveboard/shared";
import { SOCKET_URL } from "../lib/socket";
import { authHeaders } from "../lib/auth";

export function MembersPanel({
  board,
  people,
  isOwner,
  selfUserId,
  open,
  onClose,
  onSetRole,
  onRemove,
  onSetLinkAccess,
}: {
  board: Board;
  people: User[];
  isOwner: boolean;
  selfUserId: string | null;
  open: boolean;
  onClose: () => void;
  onSetRole: (userId: string, role: "editor" | "viewer") => void;
  onRemove: (userId: string) => void;
  onSetLinkAccess: (access: LinkAccess) => void;
}) {
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"editor" | "viewer">("editor");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onlineUserIds = new Set(people.map((p) => p.userId).filter(Boolean));
  const members = Object.entries(board.members).sort(
    ([, a], [, b]) => (a.role === "owner" ? -1 : b.role === "owner" ? 1 : a.addedAt - b.addedAt)
  );
  const guestsOnline = people.filter((p) => p.userId === null).length;

  async function createInviteLink() {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`${SOCKET_URL}/api/boards/${board.id}/invites`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ role: inviteRole }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) throw new Error(data.error ?? "Failed to create invite");
      await navigator.clipboard.writeText(`${window.location.origin}/invite/${data.token}`);
      setFeedback(`Invite link copied — grants ${inviteRole} access`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Failed to create invite");
    } finally {
      setBusy(false);
    }
  }

  async function inviteByEmail() {
    const email = inviteEmail.trim();
    if (!email) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`${SOCKET_URL}/api/boards/${board.id}/invites`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ role: inviteRole, email }),
      });
      const data = (await res.json()) as { added?: boolean; name?: string; error?: string };
      if (!res.ok) throw new Error(data.error ?? "Failed to invite");
      setFeedback(`${data.name} added as ${inviteRole}`);
      setInviteEmail("");
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Failed to invite");
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside className={open ? "activity members open" : "activity members"} aria-label="Board members">
      <div className="activity-head">
        <h3>Members</h3>
        <button className="icon-btn" onClick={onClose} aria-label="Close members panel">
          ×
        </button>
      </div>

      <div className="members-body">
        <ul className="member-list">
          {members.map(([userId, m]) => (
            <li key={userId} className="member-row">
              <span
                className={onlineUserIds.has(userId) ? "presence-dot on" : "presence-dot"}
                title={onlineUserIds.has(userId) ? "online" : "offline"}
              />
              <span className="member-name">
                {m.name}
                {userId === selfUserId && <em> (you)</em>}
              </span>
              {isOwner && m.role !== "owner" ? (
                <>
                  <select
                    value={m.role}
                    onChange={(e) => onSetRole(userId, e.target.value as "editor" | "viewer")}
                    aria-label={`Role for ${m.name}`}
                  >
                    <option value="editor">editor</option>
                    <option value="viewer">viewer</option>
                  </select>
                  <button
                    className="icon-btn sm danger"
                    onClick={() => window.confirm(`Remove ${m.name}?`) && onRemove(userId)}
                    aria-label={`Remove ${m.name}`}
                  >
                    ×
                  </button>
                </>
              ) : (
                <span className={`role-badge role-${m.role}`}>{m.role}</span>
              )}
            </li>
          ))}
        </ul>
        {guestsOnline > 0 && (
          <p className="muted-note">
            {guestsOnline} guest{guestsOnline > 1 ? "s" : ""} online via link access
          </p>
        )}

        {isOwner && (
          <>
            <h4 className="field-label">Invite</h4>
            <div className="seg">
              {(["editor", "viewer"] as const).map((r) => (
                <button
                  key={r}
                  className={inviteRole === r ? "seg-btn active" : "seg-btn"}
                  onClick={() => setInviteRole(r)}
                >
                  {r}
                </button>
              ))}
            </div>
            <button className="btn-secondary" onClick={createInviteLink} disabled={busy}>
              Copy invite link
            </button>
            <div className="row">
              <input
                type="email"
                value={inviteEmail}
                placeholder="Invite by email (your org only)"
                onChange={(e) => setInviteEmail(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && inviteByEmail()}
                aria-label="Invite by email"
              />
              <button className="btn-secondary sm" onClick={inviteByEmail} disabled={busy}>
                Add
              </button>
            </div>
            {feedback && <p className="muted-note">{feedback}</p>}

            <h4 className="field-label">Link access</h4>
            <select
              value={board.linkAccess}
              onChange={(e) => onSetLinkAccess(e.target.value as LinkAccess)}
              aria-label="Link access"
            >
              <option value="none">Members only</option>
              <option value="viewer">Anyone with the link can view</option>
              <option value="editor">Anyone with the link can edit</option>
            </select>
          </>
        )}
      </div>
    </aside>
  );
}
