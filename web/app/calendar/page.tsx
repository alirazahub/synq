"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { OrgEvent } from "@liveboard/shared";
import { SOCKET_URL } from "../../lib/socket";
import { authHeaders } from "../../lib/auth";
import { useAuth } from "../../hooks/useAuth";
import { SideRail } from "../../components/SideRail";
import { NotificationBell } from "../../components/NotificationBell";
import { ThemeToggle } from "../../components/ThemeToggle";
import { ScheduleForm } from "../../components/ScheduleForm";
import { clockTime } from "../../lib/format";

interface MyTask {
  boardId: string;
  boardName: string;
  cardId: string;
  title: string;
  due: number | null;
}

const DAY_MS = 86_400_000;
const START_HOUR = 8;
const END_HOUR = 19;
const HOUR_PX = 52;

function startOfWeek(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  const day = (d.getDay() + 6) % 7; // Monday = 0
  return d.getTime() - day * DAY_MS;
}

export default function CalendarPage() {
  const { account, loading, logout } = useAuth();
  const [events, setEvents] = useState<OrgEvent[]>([]);
  const [tasks, setTasks] = useState<MyTask[]>([]);
  const [weekStart, setWeekStart] = useState(() => startOfWeek(Date.now()));
  const [scheduling, setScheduling] = useState(false);

  useEffect(() => {
    if (!account) return;
    const opts = { headers: authHeaders() };
    fetch(`${SOCKET_URL}/api/events`, opts)
      .then((r) => (r.ok ? r.json() : { events: [] }))
      .then((d: { events: OrgEvent[] }) => setEvents(d.events))
      .catch(() => {});
    fetch(`${SOCKET_URL}/api/me/tasks`, opts)
      .then((r) => (r.ok ? r.json() : { tasks: [] }))
      .then((d: { tasks: MyTask[] }) => setTasks(d.tasks.filter((t) => t.due !== null)))
      .catch(() => {});
  }, [account]);

  const days = useMemo(
    () => Array.from({ length: 7 }, (_, i) => weekStart + i * DAY_MS),
    [weekStart]
  );

  const rangeLabel = useMemo(() => {
    const a = new Date(weekStart);
    const b = new Date(weekStart + 6 * DAY_MS);
    const fmt = (d: Date) => d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    return `${fmt(a)} – ${fmt(b)}`;
  }, [weekStart]);

  if (!loading && !account) {
    if (typeof window !== "undefined") window.location.href = "/login?next=/calendar";
    return null;
  }
  if (loading || !account) {
    return (
      <div className="home">
        <main className="home-main">
          <div className="board-loading">
            <div className="spinner" />
          </div>
        </main>
      </div>
    );
  }

  const todayStart = new Date(new Date().setHours(0, 0, 0, 0)).getTime();

  return (
    <div className="shell">
      <SideRail active="calendar" account={account} onLogout={logout} />
      <div className="shell-main">
        <header className="page-head">
          <div className="cal-nav">
            <h1 className="page-title">{rangeLabel}</h1>
            <button className="icon-btn" onClick={() => setWeekStart((w) => w - 7 * DAY_MS)} aria-label="Previous week">
              ‹
            </button>
            <button className="icon-btn" onClick={() => setWeekStart(startOfWeek(Date.now()))} aria-label="This week">
              Today
            </button>
            <button className="icon-btn" onClick={() => setWeekStart((w) => w + 7 * DAY_MS)} aria-label="Next week">
              ›
            </button>
          </div>
          <div className="page-head-right">
            <span className="cal-legend">
              <span className="legend-dot meeting" /> Meetings
              <span className="legend-dot task" /> Tasks due
            </span>
            <button className="btn-primary sm" onClick={() => setScheduling((v) => !v)}>
              + Meeting
            </button>
            <NotificationBell />
            <ThemeToggle />
          </div>
        </header>

        {scheduling && (
          <div className="cal-form-wrap">
            <ScheduleForm
              selfId={account.id}
              onClose={() => setScheduling(false)}
              onCreated={(ev) => {
                setEvents((cur) => [...cur, ev]);
                setScheduling(false);
              }}
            />
          </div>
        )}

        <main className="calendar">
          <div className="cal-grid">
            <div className="cal-gutter">
              <div className="cal-day-head" />
              <div className="cal-allday-gutter">due</div>
              {Array.from({ length: END_HOUR - START_HOUR }, (_, i) => (
                <div key={i} className="cal-hour" style={{ height: HOUR_PX }}>
                  {((START_HOUR + i + 11) % 12) + 1}
                  {START_HOUR + i < 12 ? "am" : "pm"}
                </div>
              ))}
            </div>

            {days.map((dayTs) => {
              const isToday = dayTs === todayStart;
              const dayEvents = events.filter(
                (e) => e.startTs >= dayTs && e.startTs < dayTs + DAY_MS
              );
              const dayTasks = tasks.filter(
                (t) => t.due !== null && t.due >= dayTs && t.due < dayTs + DAY_MS
              );
              return (
                <div key={dayTs} className={isToday ? "cal-day today" : "cal-day"}>
                  <div className="cal-day-head">
                    {new Date(dayTs).toLocaleDateString(undefined, {
                      weekday: "short",
                      day: "numeric",
                    })}
                  </div>
                  <div className="cal-allday">
                    {dayTasks.map((t) => (
                      <Link key={t.cardId} className="cal-due-chip" href={`/board/${t.boardId}`} title={`${t.title} — ${t.boardName}`}>
                        {t.title}
                      </Link>
                    ))}
                  </div>
                  <div
                    className="cal-slots"
                    style={{ height: (END_HOUR - START_HOUR) * HOUR_PX }}
                  >
                    {Array.from({ length: END_HOUR - START_HOUR }, (_, i) => (
                      <div key={i} className="cal-slot" style={{ top: i * HOUR_PX }} />
                    ))}
                    {dayEvents.map((e) => {
                      const startMin =
                        (new Date(e.startTs).getHours() - START_HOUR) * 60 +
                        new Date(e.startTs).getMinutes();
                      const top = Math.max(0, (startMin / 60) * HOUR_PX);
                      const height = Math.max(26, (e.durationMin / 60) * HOUR_PX - 2);
                      const inner = (
                        <>
                          <strong>{e.title}</strong>
                          <span>
                            {clockTime(e.startTs)} · {e.durationMin} min
                          </span>
                        </>
                      );
                      return e.meetingCode || e.conversationId ? (
                        <Link
                          key={e.id}
                          className="cal-event"
                          style={{ top, height }}
                          href={e.meetingCode ? `/meet/${e.meetingCode}` : `/messages?c=${e.conversationId}`}
                          title={`${e.title} — ${Object.values(e.participantNames).join(", ")}`}
                        >
                          {inner}
                        </Link>
                      ) : (
                        <div key={e.id} className="cal-event" style={{ top, height }} title={e.title}>
                          {inner}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </main>
      </div>
    </div>
  );
}
