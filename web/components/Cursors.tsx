"use client";
import type { User } from "@liveboard/shared";

export function Cursors({
  others,
  cursors,
}: {
  others: User[];
  cursors: Record<string, { x: number; y: number }>;
}) {
  return (
    <>
      {others.map((p) => {
        const c = cursors[p.id];
        if (!c) return null;
        return (
          <div
            key={p.id}
            className="cursor"
            style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%` }}
          >
            <svg width="14" height="18" viewBox="0 0 14 18">
              <path d="M0 0 L14 10 L7.5 10.8 L4.5 17 Z" fill={p.color} />
            </svg>
            <div className="tag" style={{ "--tag": p.color } as React.CSSProperties}>
              {p.name}
            </div>
          </div>
        );
      })}
    </>
  );
}
