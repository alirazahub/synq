"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  BadgeCheck,
  CalendarDays,
  ClipboardList,
  Kanban,
  Mail,
  MessageSquare,
  ShieldCheck,
  Video,
  X,
} from "lucide-react";
import type { OrgRole, UserStatus } from "@liveboard/shared";
import { SOCKET_URL } from "../lib/socket";
import { authHeaders } from "../lib/auth";
import { Avatar } from "./Avatar";
import { Sk, SkRows } from "./Skeleton";

export interface PersonProfile {
  id: string;
  name: string;
  email: string;
  role: OrgRole;
  status: UserStatus;
  statusText: string;
  title: string;
  avatarUrl: string | null;
  disabled: boolean;
  createdAt: number;
  online: boolean;
  busy: boolean;
  sharedBoards: { id: string; name: string }[];
  assignedCards: number;
}

const STATUS_LABEL: Record<UserStatus, string> = {
  active: "Active",
  away: "Away",
  busy: "Busy",
  dnd: "Do not disturb",
};

/**
 * A user profile card in a modal — opened from chat, member lists and the
 * admin table. Fetches the org-scoped profile for the given user id.
 */
export function ProfileCard({
  userId,
  selfId,
  onClose,
  onMessage,
}: {
  userId: string;
  /** The viewer's own account id — hides "Send message" on your own card. */
  selfId?: string;
  onClose: () => void;
  /** Override for "Send message" — used on the messages page to open the DM in place. */
  onMessage?: (userId: string) => void;
}) {
  const [profile, setProfile] = useState<PersonProfile | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setProfile(null);
    setError(null);
    fetch(`${SOCKET_URL}/api/org/people/${userId}`, { headers: authHeaders() })
      .then(async (r) => {
        const d = (await r.json()) as { profile?: PersonProfile; error?: string };
        if (!r.ok || !d.profile) throw new Error(d.error ?? "Could not load the profile");
        if (alive) setProfile(d.profile);
      })
      .catch((e: Error) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [userId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const isSelf = selfId === userId;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal profile-card"
        role="dialog"
        aria-label="User profile"
        onClick={(e) => e.stopPropagation()}
      >
        <button className="icon-btn profile-close" onClick={onClose} aria-label="Close profile">
          <X size={16} />
        </button>

        {error && <p className="form-error">{error}</p>}
        {!profile && !error && (
          <div className="sk-profile" aria-busy="true">
            <div className="sk-row">
              <Sk w={56} c />
              <div className="sk-row-text">
                <Sk w="55%" h={16} />
                <Sk w="35%" h={11} />
              </div>
            </div>
            <SkRows rows={3} />
          </div>
        )}

        {profile && (
          <>
            <div className="profile-head">
              <span className="profile-avatar-wrap">
                <Avatar id={profile.id} name={profile.name} avatarUrl={profile.avatarUrl} size="xl" />
                <span className={`profile-presence ${profile.online ? "on" : ""}`} />
              </span>
              <div className="profile-id">
                <h3>
                  {profile.name}
                  {isSelf && <span className="you-tag">you</span>}
                </h3>
                {profile.title && <p className="profile-title">{profile.title}</p>}
                <span className={`role-pill ${profile.role}`}>
                  {profile.role === "superadmin" ? <ShieldCheck size={13} /> : <BadgeCheck size={13} />}
                  {profile.role === "superadmin" ? "Superadmin" : "Member"}
                </span>
              </div>
            </div>

            <div className="profile-status">
              <span className={`status-dot st-${profile.status}`} />
              {profile.busy ? "In a meeting" : profile.online ? STATUS_LABEL[profile.status] : "Offline"}
              {profile.busy && <Video size={13} />}
              {profile.statusText && <span className="muted-note">— {profile.statusText}</span>}
            </div>

            <div className="profile-rows">
              <p><Mail size={14} /> <a href={`mailto:${profile.email}`}>{profile.email}</a></p>
              <p>
                <CalendarDays size={14} /> Joined{" "}
                {new Date(profile.createdAt).toLocaleDateString(undefined, {
                  month: "long",
                  day: "numeric",
                  year: "numeric",
                })}
              </p>
              <p><ClipboardList size={14} /> {profile.assignedCards} assigned {profile.assignedCards === 1 ? "task" : "tasks"} on shared boards</p>
            </div>

            {profile.sharedBoards.length > 0 && (
              <div className="profile-boards">
                <span className="details-label">Shared boards</span>
                <div className="profile-board-chips">
                  {profile.sharedBoards.map((b) => (
                    <Link key={b.id} href={`/board/${b.id}`} className="profile-board-chip" onClick={onClose}>
                      <Kanban size={12} /> {b.name}
                    </Link>
                  ))}
                </div>
              </div>
            )}

            {!isSelf && !profile.disabled && (
              <div className="profile-actions">
                {onMessage ? (
                  <button
                    className="btn-primary sm"
                    onClick={() => {
                      onMessage(profile.id);
                      onClose();
                    }}
                  >
                    <MessageSquare size={13} /> Send message
                  </button>
                ) : (
                  <Link href={`/messages?dm=${profile.id}`} className="btn-primary sm" onClick={onClose}>
                    <MessageSquare size={13} /> Send message
                  </Link>
                )}
              </div>
            )}
            {profile.disabled && <p className="muted-note">This account is deactivated.</p>}
          </>
        )}
      </div>
    </div>
  );
}
