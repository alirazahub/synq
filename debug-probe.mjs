// Headless probe: (1) mobile chat sidebar scrollability, (2) main-thread
// long tasks + timer/socket accumulation over ~50s on a page.
import { chromium } from "playwright-core";

const WEB = "http://localhost:3000";
const API = "http://localhost:4000";

const login = await fetch(`${API}/api/auth/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email: "ali@acme.dev", password: "password123" }),
});
const { token } = await login.json();

const browser = await chromium.launch({ channel: "msedge", headless: true });
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
});
await ctx.addInitScript(([t]) => {
  localStorage.setItem("lb-token", t);
  // Instrument timers and long tasks before any app code runs.
  window.__probe = { intervalsActive: 0, timeoutsSet: 0, longTasks: [] };
  const si = window.setInterval.bind(window);
  const ci = window.clearInterval.bind(window);
  window.setInterval = (...a) => { window.__probe.intervalsActive++; return si(...a); };
  window.clearInterval = (id) => { window.__probe.intervalsActive--; return ci(id); };
  const st = window.setTimeout.bind(window);
  window.setTimeout = (...a) => { window.__probe.timeoutsSet++; return st(...a); };
  new PerformanceObserver((list) => {
    for (const e of list.getEntries())
      window.__probe.longTasks.push({ dur: Math.round(e.duration), at: Math.round(e.startTime) });
  }).observe({ entryTypes: ["longtask"] });
}, [token]);

const page = await ctx.newPage();
page.on("console", (msg) => {
  if (msg.type() === "error") console.log("[console.error]", msg.text().slice(0, 200));
});

/* ── Test 1: mobile sidebar scroll ── */
await page.goto(`${WEB}/messages`, { waitUntil: "networkidle" });
await page.waitForTimeout(2000);
const side = await page.evaluate(() => {
  const el = document.querySelector(".msg-side");
  if (!el) return null;
  el.scrollTop = 400;
  return {
    scrollH: el.scrollHeight, clientH: el.clientHeight,
    scrollTopAfterSet: el.scrollTop,
    overflowY: getComputedStyle(el).overflowY,
    rectH: Math.round(el.getBoundingClientRect().height),
  };
});
console.log("SIDEBAR:", JSON.stringify(side));

/* ── Test 2: watch for long tasks / timer leaks over 50s ── */
console.log("watching main thread for 50s on /messages ...");
for (let i = 1; i <= 5; i++) {
  await page.waitForTimeout(10_000);
  const p = await page.evaluate(() => ({
    intervals: window.__probe.intervalsActive,
    timeouts: window.__probe.timeoutsSet,
    long: window.__probe.longTasks.filter((t) => t.dur > 150),
  }));
  console.log(`t+${i * 10}s  intervalsActive=${p.intervals} timeoutsSet=${p.timeouts} longTasks>150ms=${JSON.stringify(p.long.slice(-5))}`);
}

/* Same watch on the dashboard */
await page.goto(`${WEB}/`, { waitUntil: "networkidle" });
console.log("watching main thread for 30s on / (dashboard) ...");
for (let i = 1; i <= 3; i++) {
  await page.waitForTimeout(10_000);
  const p = await page.evaluate(() => ({
    intervals: window.__probe.intervalsActive,
    timeouts: window.__probe.timeoutsSet,
    long: window.__probe.longTasks.filter((t) => t.dur > 150),
  }));
  console.log(`t+${i * 10}s  intervalsActive=${p.intervals} timeoutsSet=${p.timeouts} longTasks>150ms=${JSON.stringify(p.long.slice(-5))}`);
}

await browser.close();
console.log("done");
