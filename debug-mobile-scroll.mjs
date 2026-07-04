// Reproduce: "list of users in messages is not scrollable on mobile".
// Opens the DM people list on a phone viewport and tries touch scrolling.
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
  userAgent:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
});
await ctx.addInitScript(([t]) => localStorage.setItem("lb-token", t), [token]);
const page = await ctx.newPage();
await page.goto(`${WEB}/messages`, { waitUntil: "networkidle" });
await page.waitForTimeout(1500);

// Open the "People" list via the Direct messages "+" button
await page.click('button[aria-label="New direct message"]');
await page.waitForTimeout(800);

const before = await page.evaluate(() => {
  const el = document.querySelector(".msg-side");
  return {
    scrollH: el.scrollHeight,
    clientH: el.clientHeight,
    scrollTop: el.scrollTop,
    peopleRows: document.querySelectorAll(".people-list li").length,
  };
});
console.log("after opening people list:", JSON.stringify(before));

// Simulate a touch drag upward (finger swipe up = scroll down)
const box = await page.locator(".msg-side").boundingBox();
const cx = box.x + box.width / 2;
await page.touchscreen.tap(cx, box.y + 300); // ensure focus
for (let i = 0; i < 3; i++) {
  // swipe: press at y=600, move to y=200
  await page.evaluate(([x]) => {
    const el = document.elementFromPoint(x, 600);
    const mk = (type, y) =>
      el.dispatchEvent(
        new TouchEvent(type, {
          bubbles: true, cancelable: true,
          touches: type === "touchend" ? [] : [new Touch({ identifier: 1, target: el, clientX: x, clientY: y })],
          changedTouches: [new Touch({ identifier: 1, target: el, clientX: x, clientY: y })],
        })
      );
    mk("touchstart", 600);
    for (let y = 600; y >= 200; y -= 50) mk("touchmove", y);
    mk("touchend", 200);
  }, [cx]);
  await page.waitForTimeout(300);
}

// Also try native wheel and programmatic scroll for comparison
const afterTouch = await page.evaluate(() => document.querySelector(".msg-side").scrollTop);
await page.mouse.wheel(0, 800).catch(() => {});
await page.waitForTimeout(400);
const afterWheel = await page.evaluate(() => document.querySelector(".msg-side").scrollTop);
await page.evaluate(() => { document.querySelector(".msg-side").scrollTop = 9999; });
const afterSet = await page.evaluate(() => document.querySelector(".msg-side").scrollTop);
console.log(`scrollTop: afterTouch=${afterTouch} afterWheel=${afterWheel} afterProgrammaticSet=${afterSet}`);

await page.screenshot({ path: "debug-mobile-scroll.png" });
await browser.close();
console.log("done");
