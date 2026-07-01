"use client";
import type { ActivityEntry } from "@liveboard/shared";
import { timeAgo } from "../lib/format";

export function ActivityFeed({
  entries,
  open,
  onClose,
}: {
  entries: ActivityEntry[];
  open: boolean;
  onClose: () => void;
}) {
  return (
    <aside className={open ? "activity open" : "activity"} aria-label="Activity feed">
      <div className="activity-head">
        <h3>Activity</h3>
        <button className="icon-btn" onClick={onClose} aria-label="Close activity feed">
          ×
        </button>
      </div>
      <div className="activity-list">
        {entries.length === 0 && <p className="muted-note">No activity yet.</p>}
        {entries.map((e) => (
          <div key={e.id} className="activity-item">
            <span className="activity-dot" style={{ background: e.actorColor }} />
            <div>
              <p>
                <strong>{e.actor}</strong> {e.message}
              </p>
              <span className="activity-time">{timeAgo(e.ts)}</span>
            </div>
          </div>
        ))}
      </div>
    </aside>
  );
}
