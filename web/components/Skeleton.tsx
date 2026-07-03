"use client";
import type { CSSProperties } from "react";

/* ── Primitives ─────────────────────────────────────────── */

/** A shimmering placeholder block. `c` makes it a circle. */
export function Sk({
  w,
  h = 14,
  c = false,
  style,
}: {
  w?: number | string;
  h?: number | string;
  c?: boolean;
  style?: CSSProperties;
}) {
  return (
    <span
      className={`sk${c ? " sk-c" : ""}`}
      style={{ width: w ?? "100%", height: c ? w : h, ...style }}
      aria-hidden
    />
  );
}

/** A stack of text-like rows — drop-in replacement for "Loading…" inside panels. */
export function SkRows({ rows = 3, avatar = false }: { rows?: number; avatar?: boolean }) {
  return (
    <div className="sk-rows" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div className="sk-row" key={i}>
          {avatar && <Sk w={30} c />}
          <div className="sk-row-text">
            <Sk w={`${62 - (i % 3) * 14}%`} h={12} />
            <Sk w={`${86 - (i % 4) * 10}%`} h={10} />
          </div>
        </div>
      ))}
    </div>
  );
}

/* ── Full-page skeletons ────────────────────────────────── */

export type SkeletonPage =
  | "dashboard"
  | "list"
  | "grid"
  | "chat"
  | "table"
  | "cards"
  | "calendar"
  | "overview"
  | "meet"
  | "board";

/** Fake side rail shown while the account is still loading. */
function RailSkeleton() {
  return (
    <nav className="rail sk-rail" aria-hidden>
      <Sk w={34} c style={{ borderRadius: 10 }} />
      <div className="sk-rail-group">
        {Array.from({ length: 6 }, (_, i) => (
          <Sk key={i} w={30} c />
        ))}
      </div>
      <div className="sk-rail-bottom">
        <Sk w={30} c />
      </div>
    </nav>
  );
}

function HeadSkeleton() {
  return (
    <header className="page-head">
      <div>
        <Sk w={190} h={24} style={{ marginBottom: 8 }} />
        <Sk w={260} h={12} />
      </div>
      <div className="page-head-right">
        <Sk w={34} c />
        <Sk w={34} c />
      </div>
    </header>
  );
}

function Body({ page }: { page: SkeletonPage }) {
  switch (page) {
    case "dashboard":
      return (
        <div className="sk-body">
          <div className="sk-cards-row">
            {Array.from({ length: 3 }, (_, i) => (
              <div className="sk-card" key={i}>
                <Sk w={90} h={11} />
                <Sk w="70%" h={18} />
                <Sk w="45%" h={12} />
              </div>
            ))}
          </div>
          <div className="sk-panels">
            <div className="sk-card">
              <Sk w={120} h={13} style={{ marginBottom: 14 }} />
              <SkRows rows={4} />
            </div>
            <div className="sk-card">
              <Sk w={140} h={13} style={{ marginBottom: 14 }} />
              <SkRows rows={4} avatar />
            </div>
          </div>
        </div>
      );
    case "list":
      return (
        <div className="sk-body sk-narrow">
          <div className="sk-chip-row">
            {Array.from({ length: 5 }, (_, i) => (
              <Sk key={i} w={72 + (i % 3) * 16} h={28} style={{ borderRadius: 99 }} />
            ))}
          </div>
          <div className="sk-card">
            <SkRows rows={6} avatar />
          </div>
        </div>
      );
    case "grid":
      return (
        <div className="sk-body">
          <Sk w={280} h={36} style={{ borderRadius: 10 }} />
          <div className="sk-grid">
            {Array.from({ length: 6 }, (_, i) => (
              <div className="sk-card" key={i}>
                <Sk w="65%" h={15} />
                <Sk w="40%" h={11} />
                <Sk h={6} style={{ marginTop: 12, borderRadius: 99 }} />
              </div>
            ))}
          </div>
        </div>
      );
    case "chat":
      return (
        <div className="sk-chat">
          <div className="sk-chat-side">
            <Sk w="70%" h={18} style={{ marginBottom: 18 }} />
            {Array.from({ length: 9 }, (_, i) => (
              <div className="sk-row" key={i}>
                <Sk w={26} c />
                <Sk w={`${55 + (i % 4) * 10}%`} h={12} />
              </div>
            ))}
          </div>
          <div className="sk-chat-main">
            <Sk w={200} h={18} style={{ marginBottom: 20 }} />
            <SkRows rows={7} avatar />
            <div className="sk-chat-composer">
              <Sk h={42} style={{ borderRadius: 12 }} />
            </div>
          </div>
        </div>
      );
    case "table":
      return (
        <div className="sk-body">
          <div className="sk-cards-row">
            {Array.from({ length: 4 }, (_, i) => (
              <div className="sk-card" key={i}>
                <Sk w={80} h={11} />
                <Sk w={46} h={20} />
              </div>
            ))}
          </div>
          <div className="sk-card">
            <SkRows rows={6} avatar />
          </div>
        </div>
      );
    case "cards":
      return (
        <div className="sk-body sk-narrow">
          {Array.from({ length: 3 }, (_, i) => (
            <div className="sk-card" key={i}>
              <Sk w={130} h={14} style={{ marginBottom: 16 }} />
              <SkRows rows={2} />
            </div>
          ))}
        </div>
      );
    case "calendar":
      return (
        <div className="sk-body">
          <div className="sk-chip-row">
            <Sk w={110} h={30} style={{ borderRadius: 8 }} />
            <Sk w={170} h={30} style={{ borderRadius: 8 }} />
          </div>
          <div className="sk-week">
            {Array.from({ length: 7 }, (_, i) => (
              <div className="sk-day" key={i}>
                <Sk w="60%" h={11} />
                <Sk h={44} style={{ borderRadius: 8 }} />
                {i % 2 === 0 && <Sk h={30} style={{ borderRadius: 8 }} />}
              </div>
            ))}
          </div>
        </div>
      );
    case "overview":
      return (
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
              <Sk h={160} style={{ borderRadius: 10 }} />
            </div>
            <div className="sk-card">
              <Sk w={120} h={13} style={{ marginBottom: 14 }} />
              <SkRows rows={4} avatar />
            </div>
          </div>
        </div>
      );
    case "meet":
      return (
        <div className="sk-body sk-narrow">
          <div className="sk-card" style={{ alignItems: "center", textAlign: "center", padding: 34 }}>
            <Sk w={54} c />
            <Sk w={220} h={18} />
            <Sk w={300} h={12} />
            <div className="sk-chip-row" style={{ justifyContent: "center", marginTop: 10 }}>
              <Sk w={140} h={38} style={{ borderRadius: 10 }} />
              <Sk w={140} h={38} style={{ borderRadius: 10 }} />
            </div>
          </div>
          <div className="sk-card">
            <Sk w={130} h={13} style={{ marginBottom: 14 }} />
            <SkRows rows={3} />
          </div>
        </div>
      );
    case "board":
      return (
        <div className="sk-board">
          {Array.from({ length: 4 }, (_, col) => (
            <div className="sk-col" key={col}>
              <Sk w={110} h={12} style={{ marginBottom: 4 }} />
              {Array.from({ length: 3 - (col % 2) }, (_, i) => (
                <div className="sk-card" key={i}>
                  <Sk w="80%" h={13} />
                  <Sk w="55%" h={10} />
                </div>
              ))}
            </div>
          ))}
        </div>
      );
  }
}

/**
 * Full app-shell placeholder: fake rail + page header + a body that matches
 * the destination layout, so navigation doesn't flash a blank spinner page.
 */
export function AppSkeleton({ page }: { page: SkeletonPage }) {
  return (
    <div className="shell" aria-busy="true" aria-label="Loading page">
      <RailSkeleton />
      <div className="shell-main">
        <HeadSkeleton />
        <main className="sk-main">
          <Body page={page} />
        </main>
      </div>
    </div>
  );
}
