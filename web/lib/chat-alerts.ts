"use client";

/**
 * Cross-page chat alert plumbing.
 *
 * The messages page registers which conversation is on screen so the global
 * alerts hook (badge/toast/sound/desktop) can stay quiet for messages the
 * user is already reading. It also fires a refresh event whenever read
 * markers change so the rail badge updates instantly.
 */

let activeConvId: string | null = null;

export function setActiveConv(id: string | null): void {
  activeConvId = id;
}

export function getActiveConv(): string | null {
  return activeConvId;
}

/** Ask the alerts hook to re-fetch the total unread count. */
export function notifyUnreadRefresh(): void {
  window.dispatchEvent(new Event("lb:unread-refresh"));
}

/* Short two-tone ping, synthesized so we don't need an audio asset.
 * Browsers block audio before the first user gesture — failures are fine. */
let audioCtx: AudioContext | null = null;

export function playPing(): void {
  try {
    audioCtx ??= new AudioContext();
    if (audioCtx.state === "suspended") void audioCtx.resume();
    const now = audioCtx.currentTime;
    for (const [freq, at] of [
      [880, 0],
      [1174.66, 0.09],
    ] as const) {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, now + at);
      gain.gain.exponentialRampToValueAtTime(0.12, now + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.22);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(now + at);
      osc.stop(now + at + 0.25);
    }
  } catch {
    // no audio available — stay silent
  }
}
