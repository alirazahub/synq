"use client";
import Link from "next/link";
import { Wordmark } from "../../components/Logo";
import { useEffect, useMemo, useState } from "react";
import type { OrgEvent } from "@liveboard/shared";
import { SOCKET_URL } from "../../lib/socket";
import { authHeaders } from "../../lib/auth";
import { useAuth } from "../../hooks/useAuth";
import { SideRail } from "../../components/SideRail";
import { ThemeToggle } from "../../components/ThemeToggle";
import { ScheduleForm } from "../../components/ScheduleForm";
import { clockTime } from "../../lib/format";
import { CalendarPlus, Video } from "lucide-react";

const CODE_RE = /([a-z]{3}-[a-z]{4}-[a-z]{3})/;

export default function MeetHubPage() {
  const { account, loading, logout } = useAuth();
  const [events, setEvents] = useState<OrgEvent[]>([]);
  const [joinCode, setJoinCode] = useState("");
  const [scheduling, setScheduling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!account) return;
    fetch(`${SOCKET_URL}/api/events`, { headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : { events: [] }))
      .then((d: { events: OrgEvent[] }) => setEvents(d.events))
      .catch(() => {});
  }, [account, scheduling]);

  const upcoming = useMemo(() => {
    const now = Date.now();
    return events
      .filter((e) => e.startTs + e.durationMin * 60_000 >= now)
      .sort((a, b) => a.startTs - b.startTs)
      .slice(0, 8);
  }, [events]);

  const newMeeting = async () => {
    setCreating(true);
    setError(null);
    try {
      const res = await fetch(`${SOCKET_URL}/api/meetings`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({}),
      });
      const data = (await res.json()) as { meeting?: { code: string }; error?: string };
      if (!res.ok || !data.meeting) throw new Error(data.error ?? "Could not create a meeting");
      window.location.href = `/meet/${data.meeting.code}`;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create a meeting");
      setCreating(false);
    }
  };

  const joinByCode = () => {
    const match = CODE_RE.exec(joinCode.toLowerCase());
    if (!match) {
      setError("That doesn't look like a meeting code (e.g. abc-defg-hij)");
      return;
    }
    window.location.href = `/meet/${match[1]}`;
  };

  if (!loading && !account) {
    return (
      <div className="home">
        <header className="topbar">
          <Link href="/" className="wordmark">
            <Wordmark />
          </Link>
          <ThemeToggle />
        </header>
        <main className="auth-main">
          <div className="panel auth-panel">
            <h2>Meetings are for signed-in users</h2>
            <p className="muted-note">Sign in to start or join video meetings.</p>
            <Link className="btn-primary" style={{ textAlign: "center", marginTop: 16 }} href="/login?next=/meet">
              Sign in
            </Link>
          </div>
        </main>
      </div>
    );
  }

  if (!account) {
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

  return (
    <div className="shell">
      <SideRail active="meet" account={account} onLogout={logout} />
      <main className="shell-main meet-hub">
        <section className="meet-hero">
          <h1>Video meetings for your team</h1>
          <p className="muted-note">
            Start an instant meeting, join with a code, or schedule one — no huddles hidden in
            chat, one dedicated place like Google Meet.
          </p>
          <div className="meet-actions">
            <button className="btn-primary" onClick={newMeeting} disabled={creating}>
              <Video size={16} /> {creating ? "Creating…" : "New meeting"}
            </button>
            <div className="meet-join">
              <input
                value={joinCode}
                placeholder="Enter a code or link"
                onChange={(e) => setJoinCode(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && joinByCode()}
                aria-label="Meeting code"
              />
              <button className="btn-secondary" onClick={joinByCode} disabled={!joinCode.trim()}>
                Join
              </button>
            </div>
            <button className="btn-secondary" onClick={() => setScheduling(true)}>
              <CalendarPlus size={16} /> Schedule
            </button>
          </div>
          {error && <p className="form-error">{error}</p>}
        </section>

        {scheduling && (
          <ScheduleForm
            selfId={account.id}
            onClose={() => setScheduling(false)}
            onCreated={() => setScheduling(false)}
          />
        )}

        <section className="meet-upcoming">
          <h2>Upcoming meetings</h2>
          {upcoming.length === 0 && (
            <p className="muted-note">
              Nothing scheduled. Use <strong>Schedule</strong> here, the Calendar page, or type{" "}
              <code>/meet Title</code> in any chat.
            </p>
          )}
          <ul className="meet-list">
            {upcoming.map((e) => {
              const started = Date.now() >= e.startTs - 5 * 60_000;
              const day = new Date(e.startTs).toLocaleDateString(undefined, {
                weekday: "short",
                month: "short",
                day: "numeric",
              });
              return (
                <li key={e.id} className="meet-row">
                  <div className="meet-row-when">
                    <strong>{clockTime(e.startTs)}</strong>
                    <span>{day}</span>
                  </div>
                  <div className="meet-row-info">
                    <strong>{e.title}</strong>
                    <span className="muted-note">
                      {e.durationMin} min · {e.participantIds.length}{" "}
                      {e.participantIds.length === 1 ? "person" : "people"} · by {e.createdByName}
                    </span>
                  </div>
                  {e.meetingCode ? (
                    <Link
                      className={started ? "btn-primary sm" : "btn-secondary sm"}
                      href={`/meet/${e.meetingCode}`}
                    >
                      {started ? "Join now" : "Open room"}
                    </Link>
                  ) : (
                    <span className="muted-note">no room</span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </main>
    </div>
  );
}
