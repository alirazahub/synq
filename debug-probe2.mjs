// Probe 2: long-task watch on calendar/boards/board/meet pages, then simulate
// an unreachable socket server (prod cold-start) and watch reconnect churn.
import { chromium } from "playwright-core";

const WEB = "http://localhost:3000";
const API = "http://localhost:4000";

const login = await fetch(`${API}/api/auth/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email: "ali@acme.dev", password: "password123" }),
});
const { token } = await login.json();
const boardsRes = await fetch(`${API}/api/boards`, { headers: { Authorization: `Bearer ${token}` } });
const { boards } = await boardsRes.json();
const boardId = boards[0]?.id;

const browser = await chromium.launch({ channel: "msedge", headless: true });

async function watch(ctx, url, secs, label) {
  const page = await ctx.newPage();
  await page.goto(url, { waitUntil: "networkidle" }).catch(() => {});
  for (let i = 1; i <= secs / 10; i++) {
    await page.waitForTimeout(10_000);
    const p = await page.evaluate(() => ({
      intervals: window.__probe.intervalsActive,
      timeouts: window.__probe.timeoutsSet,
      long: window.__probe.longTasks.filter((t) => t.dur > 150),
    })).catch(() => null);
    if (!p) { console.log(`${label} t+${i * 10}s  (page gone)`); break; }
    console.log(`${label} t+${i * 10}s  intervals=${p.intervals} timeouts=${p.timeouts} long=${JSON.stringify(p.long.slice(-6))}`);
  }
  await page.close();
}

function makeCtx(blockSocket) {
  return browser.newContext({ viewport: { width: 1280, height: 800 } }).then(async (ctx) => {
    await ctx.addInitScript(([t]) => {
      localStorage.setItem("lb-token", t);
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
    if (blockSocket) {
      // Simulate a sleeping/unreachable API server for websockets + polling.
      await ctx.route("**/socket.io/**", (r) => r.abort());
    }
    return ctx;
  });
}

const ctx = await makeCtx(false);
await watch(ctx, `${WEB}/calendar`, 30, "CAL ");
await watch(ctx, `${WEB}/boards`, 20, "BRDS");
if (boardId) await watch(ctx, `${WEB}/board/${boardId}`, 30, "BORD");
await watch(ctx, `${WEB}/meet`, 20, "MEET");
await ctx.close();

console.log("--- now with socket.io blocked (reconnect storm sim) ---");
const ctx2 = await makeCtx(true);
await watch(ctx2, `${WEB}/`, 40, "DASH-NOSOCK");
await ctx2.close();

await browser.close();
console.log("done");
