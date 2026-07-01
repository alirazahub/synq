"use client";
import { useMemo } from "react";
import type { Board, CardPriority } from "@liveboard/shared";

const PRIORITY_ORDER: CardPriority[] = ["urgent", "high", "medium", "low"];
const DAY = 86_400_000;

export function InsightsPanel({
  board,
  open,
  onClose,
}: {
  board: Board | null;
  open: boolean;
  onClose: () => void;
}) {
  const stats = useMemo(() => {
    if (!board) return null;
    const cards = Object.values(board.cards);
    const total = cards.length;
    const now = Date.now();

    const byColumn = board.columns.map((col) => ({
      title: col.title,
      count: col.cardIds.length,
      wipLimit: col.wipLimit,
      over: col.wipLimit !== null && col.cardIds.length > col.wipLimit,
    }));
    const maxCol = Math.max(1, ...byColumn.map((c) => c.count));

    const byPriority = PRIORITY_ORDER.map((p) => ({
      priority: p,
      count: cards.filter((c) => c.priority === p).length,
    }));

    const overdue = cards.filter((c) => c.dueDate && c.dueDate < now).length;
    const dueSoon = cards.filter(
      (c) => c.dueDate && c.dueDate >= now && c.dueDate < now + 7 * DAY
    ).length;

    const lastColumn = board.columns[board.columns.length - 1];
    const doneCount = lastColumn?.cardIds.length ?? 0;

    const checklistItems = cards.flatMap((c) => c.checklist);
    const checklistDone = checklistItems.filter((i) => i.done).length;

    const activityLastHour = board.activity.filter((a) => now - a.ts < 3_600_000).length;

    // Workload: how tasks are distributed across members
    const workload = Object.entries(board.members)
      .map(([id, m]) => {
        const mine = cards.filter((c) => c.assignees.includes(id));
        return {
          id,
          name: m.name,
          count: mine.length,
          overdue: mine.filter((c) => c.dueDate && c.dueDate < now).length,
        };
      })
      .sort((a, b) => b.count - a.count);
    const maxLoad = Math.max(1, ...workload.map((w) => w.count));
    const unassigned = cards.filter((c) => c.assignees.length === 0).length;
    const lockedCount = cards.filter((c) => c.locked).length;

    return {
      workload,
      maxLoad,
      unassigned,
      lockedCount,
      total,
      byColumn,
      maxCol,
      byPriority,
      overdue,
      dueSoon,
      doneCount,
      donePct: total ? Math.round((doneCount / total) * 100) : 0,
      lastColumnTitle: lastColumn?.title ?? "Done",
      checklistDone,
      checklistTotal: checklistItems.length,
      activityLastHour,
      comments: cards.reduce((n, c) => n + c.comments.length, 0),
    };
  }, [board]);

  return (
    <aside className={open ? "activity insights open" : "activity insights"} aria-label="Board insights">
      <div className="activity-head">
        <h3>Insights</h3>
        <button className="icon-btn" onClick={onClose} aria-label="Close insights">
          ×
        </button>
      </div>

      {stats && (
        <div className="insights-body">
          <div className="stat-grid">
            <div className="stat">
              <span className="stat-value">{stats.total}</span>
              <span className="stat-label">cards</span>
            </div>
            <div className="stat">
              <span className="stat-value">{stats.donePct}%</span>
              <span className="stat-label">in {stats.lastColumnTitle}</span>
            </div>
            <div className="stat">
              <span className={stats.overdue ? "stat-value danger" : "stat-value"}>
                {stats.overdue}
              </span>
              <span className="stat-label">overdue</span>
            </div>
            <div className="stat">
              <span className="stat-value">{stats.dueSoon}</span>
              <span className="stat-label">due in 7d</span>
            </div>
          </div>

          <h4 className="field-label">Cards per column</h4>
          <div className="bar-chart">
            {stats.byColumn.map((c) => (
              <div key={c.title} className="bar-row">
                <span className="bar-name">{c.title}</span>
                <div className="bar-track">
                  <div
                    className={c.over ? "bar over" : "bar"}
                    style={{ width: `${(c.count / stats.maxCol) * 100}%` }}
                  />
                </div>
                <span className="bar-count">
                  {c.count}
                  {c.wipLimit !== null && `/${c.wipLimit}`}
                </span>
              </div>
            ))}
          </div>

          <h4 className="field-label">By priority</h4>
          <div className="bar-chart">
            {stats.byPriority.map((p) => (
              <div key={p.priority} className="bar-row">
                <span className={`bar-name prio-${p.priority}`}>{p.priority}</span>
                <div className="bar-track">
                  <div
                    className={`bar prio-bar-${p.priority}`}
                    style={{
                      width: `${stats.total ? (p.count / stats.total) * 100 : 0}%`,
                    }}
                  />
                </div>
                <span className="bar-count">{p.count}</span>
              </div>
            ))}
          </div>

          {stats.workload.length > 0 && (
            <>
              <h4 className="field-label">Workload</h4>
              <div className="bar-chart">
                {stats.workload.map((w) => (
                  <div key={w.id} className="bar-row">
                    <span className="bar-name" title={w.name}>
                      {w.name}
                    </span>
                    <div className="bar-track">
                      <div
                        className={w.overdue > 0 ? "bar over" : "bar"}
                        style={{ width: `${(w.count / stats.maxLoad) * 100}%` }}
                      />
                    </div>
                    <span className="bar-count">
                      {w.count}
                      {w.overdue > 0 && <em className="overdue-tag"> ({w.overdue} late)</em>}
                    </span>
                  </div>
                ))}
              </div>
              <div className="insight-lines">
                <p>
                  Unassigned cards: <strong>{stats.unassigned}</strong>
                </p>
                <p>
                  Locked cards: <strong>{stats.lockedCount}</strong>
                </p>
              </div>
            </>
          )}

          <h4 className="field-label">Progress</h4>
          <div className="insight-lines">
            <p>
              Checklist items: <strong>{stats.checklistDone}</strong> / {stats.checklistTotal} done
            </p>
            <p>
              Comments: <strong>{stats.comments}</strong>
            </p>
            <p>
              Changes in the last hour: <strong>{stats.activityLastHour}</strong>
            </p>
          </div>
        </div>
      )}
    </aside>
  );
}
