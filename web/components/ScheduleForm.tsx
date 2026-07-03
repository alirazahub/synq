"use client";
import { useEffect, useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import type { OrgEvent, OrgPerson } from "@liveboard/shared";
import { SOCKET_URL } from "../lib/socket";
import { authHeaders } from "../lib/auth";

function toLocalInput(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Round now up to the next half hour, formatted for <input type="datetime-local">. */
function nextSlotLocal(): string {
  const d = new Date(Date.now() + 30 * 60_000);
  d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0);
  return toLocalInput(d.getTime());
}

/** Create-meeting form: title, time, duration, org participants. */
export function ScheduleForm({
  selfId,
  onCreated,
  onClose,
  defaultStart,
}: {
  selfId: string;
  onCreated: (event: OrgEvent) => void;
  onClose: () => void;
  /** epoch ms to prefill the start time (e.g. a clicked calendar slot) */
  defaultStart?: number;
}) {
  const [people, setPeople] = useState<OrgPerson[]>([]);
  const [title, setTitle] = useState("");
  const [when, setWhen] = useState(defaultStart ? toLocalInput(defaultStart) : nextSlotLocal());
  const [duration, setDuration] = useState(30);
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [personQuery, setPersonQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const visiblePeople = useMemo(() => {
    const q = personQuery.trim().toLowerCase();
    const matched = q
      ? people.filter(
          (p) => p.name.toLowerCase().includes(q) || p.email.toLowerCase().includes(q)
        )
      : people;
    // Selected people float to the top so they never vanish behind the filter.
    return [...matched].sort((a, b) => Number(pick.has(b.id)) - Number(pick.has(a.id)));
  }, [people, personQuery, pick]);

  const selected = people.filter((p) => pick.has(p.id));

  useEffect(() => {
    fetch(`${SOCKET_URL}/api/org/people`, { headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : { people: [] }))
      .then((d: { people: OrgPerson[] }) => setPeople(d.people.filter((p) => p.id !== selfId)))
      .catch(() => {});
  }, [selfId]);

  async function create() {
    const startTs = new Date(when).getTime();
    if (!title.trim() || !Number.isFinite(startTs)) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${SOCKET_URL}/api/events`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({
          title: title.trim(),
          startTs,
          durationMin: duration,
          participantIds: [...pick],
        }),
      });
      const data = (await res.json()) as { event?: OrgEvent; error?: string };
      if (!res.ok || !data.event) throw new Error(data.error ?? "Could not schedule");
      onCreated(data.event);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not schedule");
      setBusy(false);
    }
  }

  return (
    <div className="schedule-form panel">
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Meeting title"
        maxLength={120}
        autoFocus
        aria-label="Meeting title"
      />
      <div className="row">
        <input
          type="datetime-local"
          value={when}
          onChange={(e) => setWhen(e.target.value)}
          aria-label="Start time"
        />
        <select
          value={duration}
          onChange={(e) => setDuration(Number(e.target.value))}
          aria-label="Duration"
        >
          <option value={15}>15 min</option>
          <option value={30}>30 min</option>
          <option value={45}>45 min</option>
          <option value={60}>1 hour</option>
          <option value={90}>1.5 hours</option>
        </select>
      </div>
      {people.length > 0 && (
        <div className="schedule-invitees">
          {selected.length > 0 && (
            <div className="invitee-tags">
              {selected.map((p) => (
                <button
                  key={p.id}
                  className="invitee-tag"
                  onClick={() => {
                    const next = new Set(pick);
                    next.delete(p.id);
                    setPick(next);
                  }}
                  title={`Remove ${p.name}`}
                >
                  {p.name} <X size={11} />
                </button>
              ))}
            </div>
          )}
          <div className="people-search">
            <Search size={13} />
            <input
              value={personQuery}
              onChange={(e) => setPersonQuery(e.target.value)}
              placeholder="Search people to invite…"
              aria-label="Search people"
            />
          </div>
          <div className="schedule-people">
            {visiblePeople.map((p) => (
              <label key={p.id} className="pick-row">
                <input
                  type="checkbox"
                  checked={pick.has(p.id)}
                  onChange={(e) => {
                    const next = new Set(pick);
                    if (e.target.checked) next.add(p.id);
                    else next.delete(p.id);
                    setPick(next);
                  }}
                />
                <span className="pick-name">{p.name}</span>
                <span className="pick-email">{p.email}</span>
              </label>
            ))}
            {visiblePeople.length === 0 && (
              <p className="muted-note">No one matches “{personQuery}”.</p>
            )}
          </div>
        </div>
      )}
      {people.length === 0 && (
        <p className="muted-note">No one else in your org yet — you can still hold the slot.</p>
      )}
      {error && <p className="form-error">{error}</p>}
      <div className="row">
        <button className="btn-primary sm" onClick={create} disabled={busy || !title.trim()}>
          {busy ? "Scheduling…" : "Schedule"}
        </button>
        <button className="btn-secondary sm" onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}
