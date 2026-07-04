"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { orgOf } from "@liveboard/shared";
import { SOCKET_URL } from "../../lib/socket";
import { authHeaders } from "../../lib/auth";
import { useAuth } from "../../hooks/useAuth";
import { SideRail } from "../../components/SideRail";
import { AppSkeleton, Sk, SkRows } from "../../components/Skeleton";
import { NotificationBell } from "../../components/NotificationBell";
import { ThemeToggle } from "../../components/ThemeToggle";
import { colorForId, initials, timeAgo } from "../../lib/format";

interface Overview {
  kpis: { boards: number; doneThisWeek: number; overdue: number; unassigned: number };
  boards: { id: string; name: string; total: number; done: number; overdue: number }[];
  load: { userId: string; name: string; count: number; overdue: number }[];
  activity: {
    id: string;
    type: string;
    actor: string;
    message: string;
    ts: number;
    boardId: string;
    boardName: string;
  }[];
}

export default function OverviewPage() {
  const { account, loading, logout } = useAuth();
  const [data, setData] = useState<Overview | null>(null);

  useEffect(() => {
    if (!account) return;
    fetch(`${SOCKET_URL}/api/me/overview`, { headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: Overview | null) => setData(d))
      .catch(() => {});
  }, [account]);

  if (!loading && !account) {
    if (typeof window !== "undefined") window.location.href = "/login?next=/overview";
    return null;
  }
  if (loading || !account) {
    return <AppSkeleton page="overview" />;
  }

  const maxLoad = Math.max(1, ...(data?.load.map((l) => l.count) ?? [1]));

  return (
    <div className="shell">
      <SideRail active="overview" account={account} onLogout={logout} />
      <div className="shell-main">
        <header className="page-head">
          <div>
            <h1 className="page-title">{orgOf(account.email).split(".")[0]} — overview</h1>
            <p className="page-meta">Across every board you belong to</p>
          </div>
          <div className="page-head-right">
            <NotificationBell />
            <ThemeToggle />
          </div>
        </header>

        <main className="overview">
          {!data ? (
            <div className="sk-body">
              <div className="sk-cards-row">
                {Array.from({ length: 4 }, (_, i) => (
                  <div className="sk-card" key={i}>
                    <Sk w={90} h={11} />
                    <Sk w={54} h={22} />
                  </div>
                ))}
              </div>
              <div className="sk-panels">
                <div className="sk-card">
                  <Sk w={140} h={13} style={{ marginBottom: 14 }} />
                  <SkRows rows={4} />
                </div>
                <div className="sk-card">
                  <Sk w={120} h={13} style={{ marginBottom: 14 }} />
                  <SkRows rows={4} avatar />
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="kpi-row">
                <div className="kpi">
                  <span className="kpi-label">Tasks shipped</span>
                  <strong className="kpi-value">{data.kpis.doneThisWeek}</strong>
                  <span className="kpi-sub">this week</span>
                </div>
                <div className="kpi">
                  <span className="kpi-label">Boards</span>
                  <strong className="kpi-value">{data.kpis.boards}</strong>
                  <span className="kpi-sub">
                    {data.boards.filter((b) => b.overdue > 0).length > 0
                      ? `${data.boards.filter((b) => b.overdue > 0).length} at risk`
                      : "all on track"}
                  </span>
                </div>
                <div className="kpi">
                  <span className="kpi-label">Overdue</span>
                  <strong className={data.kpis.overdue > 0 ? "kpi-value warn" : "kpi-value"}>
                    {data.kpis.overdue}
                  </strong>
                  <span className="kpi-sub">open past due</span>
                </div>
                <div className="kpi">
                  <span className="kpi-label">Unassigned</span>
                  <strong className={data.kpis.unassigned > 0 ? "kpi-value warn" : "kpi-value"}>
                    {data.kpis.unassigned}
                  </strong>
                  <span className="kpi-sub">tasks without an owner</span>
                </div>
              </div>

              <div className="overview-grid">
                <section className="panel">
                  <h2>Projects</h2>
                  {data.boards.length === 0 ? (
                    <p className="muted-note">
                      No boards yet — <Link href="/">create one from Home</Link>.
                    </p>
                  ) : (
                    <ul className="proj-list">
                      {data.boards.map((b) => {
                        const pct = b.total === 0 ? 0 : Math.round((b.done / b.total) * 100);
                        const risk = b.overdue > 0;
                        return (
                          <li key={b.id}>
                            <Link href={`/board/${b.id}`} className="proj-row">
                              <span className={risk ? "legend-dot risk" : "legend-dot ok"} />
                              <span className="proj-name">{b.name}</span>
                              <span className="proj-bar">
                                <span
                                  className={risk ? "proj-fill risk" : "proj-fill"}
                                  style={{ width: `${pct}%` }}
                                />
                              </span>
                              <span className={risk ? "proj-meta risk" : "proj-meta"}>
                                {risk ? `${b.overdue} overdue` : `${b.done}/${b.total} done`}
                              </span>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  <h2 style={{ marginTop: 24 }}>Team load</h2>
                  {data.load.length === 0 ? (
                    <p className="muted-note">Assign tasks to teammates to see workload here.</p>
                  ) : (
                    <ul className="load-list">
                      {data.load.map((l) => {
                        const pct = Math.round((l.count / maxLoad) * 100);
                        const heavy = pct >= 85;
                        return (
                          <li key={l.userId} className="load-row">
                            <span
                              className="assignee-avatar"
                              style={{ background: colorForId(l.userId) }}
                            >
                              {initials(l.name)}
                            </span>
                            <span className="proj-bar">
                              <span
                                className={heavy || l.overdue > 0 ? "proj-fill risk" : "proj-fill"}
                                style={{ width: `${Math.max(6, pct)}%` }}
                              />
                            </span>
                            <span className={heavy || l.overdue > 0 ? "proj-meta risk" : "proj-meta"}>
                              {l.count} open{l.overdue > 0 ? ` · ${l.overdue} overdue` : ""}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>

                <section className="panel">
                  <h2>Activity</h2>
                  {data.activity.length === 0 ? (
                    <p className="muted-note">Recent board activity shows up here.</p>
                  ) : (
                    <ul className="ov-activity">
                      {data.activity.map((a) => (
                        <li key={`${a.boardId}-${a.id}`}>
                          <Link href={`/board/${a.boardId}`}>
                            <span className="ov-act-msg">
                              <strong>{a.actor}</strong> {a.message}
                            </span>
                            <span className="ov-act-meta">
                              {a.boardName} · {timeAgo(a.ts)}
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
