"use client";
import { colorForId, initials } from "../lib/format";
import { SOCKET_URL } from "../lib/socket";

/**
 * User avatar: uploaded picture when available, colored initials otherwise.
 * Sizes follow the existing .assignee-avatar CSS (default 24px, lg 40px, xl 72px).
 */
export function Avatar({
  id,
  name,
  avatarUrl,
  size,
}: {
  id: string;
  name: string;
  avatarUrl?: string | null;
  size?: "lg" | "xl";
}) {
  const cls = `assignee-avatar${size ? ` ${size}` : ""}`;
  if (avatarUrl) {
    return (
      <span className={`${cls} has-img`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`${SOCKET_URL}${avatarUrl}`} alt={name} />
      </span>
    );
  }
  return (
    <span className={cls} style={{ background: colorForId(id) }}>
      {initials(name)}
    </span>
  );
}
