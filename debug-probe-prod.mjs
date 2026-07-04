// Long-task probe against the DEPLOYED app (Vercel web + Koyeb API).
import { chromium } from "playwright-core";

const WEB = "https://liveboard-web.vercel.app";
const API = "https://youngest-cyndie-alirazahub-3fec3e17.koyeb.app";

console.log("waking API ...");
const t0 = Date.now();
const health = await fetch(`${API}/health`).then((r) => r.json()).catch((e) => ({ err: String(e) }));
console.log("health:", JSON.stringify(health), `(${Date.now() - t0}ms)`);

const login = await fetch(`${API}/api/auth/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email: "ali@acme.dev", password: "password123" }),
});
const { token } = await login.json();
if (!token) { console.log("login failed"); process.exit(1); }

const browser = await chromium.launch({ channel: "msedge", headless: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
await ctx.addInitScript(([t]) => {
  localStorage.setItem("lb-token", t);
  window.__probe = { intervalsActive: 0, timeoutsSet: 0, longTasks: [], sockErr: 0 };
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
page.on("console", (m) => {
  if (m.type() === "error") console.log("[err]", m.text().slice(0, 160));
});

async function watch(url, secs, label) {
  await page.goto(url, { waitUntil: "networkidle" }).catch(() => {});
  for (let i = 1; i <= secs / 10; i++) {
    await page.waitForTimeout(10_000);
    const p = await page.evaluate(() => ({
      intervals: window.__probe.intervalsActive,
      timeouts: window.__probe.timeoutsSet,
      long: window.__probe.longTasks.filter((t) => t.dur > 150),
    }));
    console.log(`${label} t+${i * 10}s intervals=${p.intervals} timeouts=${p.timeouts} long=${JSON.stringify(p.long.slice(-6))}`);
  }
}

await watch(`${WEB}/`, 60, "DASH");
await watch(`${WEB}/messages`, 60, "MSGS");

await browser.close();
console.log("done");
