/* Live smoke test: org directory, real-time invite notifications, DMs, group chats.
 * Run from web/: node smoke-org.mjs */
import { io } from "socket.io-client";

const API = "http://localhost:4000";
const run = Date.now().toString(36);
const ORG = `corp-${run}.com`;
let failures = 0;

function check(label, ok, extra = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${extra ? ` — ${extra}` : ""}`);
  if (!ok) failures += 1;
}

async function req(method, path, body, token) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

function connect(token) {
  return new Promise((resolve, reject) => {
    const s = io(API, { auth: { token }, transports: ["websocket"] });
    s.on("connect", () => resolve(s));
    s.on("connect_error", reject);
    setTimeout(() => reject(new Error("connect timeout")), 5000);
  });
}

/** Wait for a single named event (or time out). */
function waitFor(socket, event, ms = 4000) {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms);
    socket.once(event, (data) => {
      clearTimeout(t);
      resolve(data);
    });
  });
}

// 1. Three accounts: Alice & Bob share an org; Carol is outside it
const alice = (await req("POST", "/api/auth/register", { name: "Alice", email: `alice@${ORG}`, password: "password123" })).json;
const bob = (await req("POST", "/api/auth/register", { name: "Bob", email: `bob@${ORG}`, password: "password123" })).json;
const carol = (await req("POST", "/api/auth/register", { name: "Carol", email: `carol@other-${run}.net`, password: "password123" })).json;
check("register 3 accounts", !!(alice.token && bob.token && carol.token));

// 2. Org directory: Alice sees Bob but never Carol
const dir = (await req("GET", "/api/org/people", null, alice.token)).json;
check(
  "org directory lists same-domain people only",
  dir.org === ORG && dir.people.some((p) => p.id === bob.account.id) && !dir.people.some((p) => p.id === carol.account.id),
  `org=${dir.org}, people=${dir.people?.map((p) => p.name).join(",")}`
);

// 3. Real-time invite notification: Bob is online and gets notify:new instantly
const sBob = await connect(bob.token);
const board = (await req("POST", "/api/boards", { name: "Org smoke board" }, alice.token)).json;
const bobNotify = waitFor(sBob, "notify:new");
const inv = await req("POST", `/api/boards/${board.id}/invites`, { role: "editor", email: `bob@${ORG}` }, alice.token);
check("direct invite within org succeeds", inv.status === 201);
const n = await bobNotify;
check(
  "invitee receives real-time notification",
  n?.type === "board.invite" && n.title.includes("Alice") && n.link === `/board/${board.id}`,
  n?.title ?? "no event"
);

// 4. Cross-org direct invite is rejected
const invX = await req("POST", `/api/boards/${board.id}/invites`, { role: "editor", email: `carol@other-${run}.net` }, alice.token);
check("cross-org direct invite rejected (403)", invX.status === 403, invX.json.error ?? "");

// 5. DM within org; Bob gets conv:new and dm:new live
const sAlice = await connect(alice.token);
const bobConv = waitFor(sBob, "conv:new");
const dm = (await req("POST", "/api/conversations", { kind: "dm", userId: bob.account.id }, alice.token)).json;
check("create DM within org", !!dm.conversation?.id);
const convEvt = await bobConv;
check("other member receives conv:new live", convEvt?.id === dm.conversation.id);

const bobDm = waitFor(sBob, "dm:new");
sAlice.emit("dm:send", { convId: dm.conversation.id, text: "hello from Alice" });
const msg = await bobDm;
check("DM delivered in real time", msg?.text === "hello from Alice" && msg.authorName === "Alice");

// 6. DM dedup: opening the same DM again returns the existing conversation
const dm2 = (await req("POST", "/api/conversations", { kind: "dm", userId: bob.account.id }, alice.token)).json;
check("DM is unique per pair (reused)", dm2.conversation?.id === dm.conversation.id && dm2.existing === true);

// 7. Cross-org DM is rejected
const dmX = await req("POST", "/api/conversations", { kind: "dm", userId: carol.account.id }, alice.token);
check("cross-org DM rejected (403)", dmX.status === 403, dmX.json.error ?? "");

// 8. Group chat within org; Bob gets conv:new + a chat.group notification
const bobConv2 = waitFor(sBob, "conv:new");
const bobNotify2 = waitFor(sBob, "notify:new");
const grp = (await req("POST", "/api/conversations", { kind: "group", name: "Launch crew", memberIds: [bob.account.id] }, alice.token)).json;
check("create group chat", grp.conversation?.kind === "group" && grp.conversation.memberIds.length === 2);
check("group conv:new received live", (await bobConv2)?.id === grp.conversation.id);
const gn = await bobNotify2;
check("group invite notification received", gn?.type === "chat.group" && gn.title.includes("Launch crew"), gn?.title ?? "no event");

// 9. Cross-org group is rejected
const grpX = await req("POST", "/api/conversations", { kind: "group", name: "Mixed", memberIds: [bob.account.id, carol.account.id] }, alice.token);
check("group with outsider rejected (403)", grpX.status === 403);

// 10. Offline members get persistent message notifications
sBob.disconnect();
await new Promise((r) => setTimeout(r, 300));
sAlice.emit("dm:send", { convId: dm.conversation.id, text: "are you there?" });
await new Promise((r) => setTimeout(r, 600));
const bobNotifs = (await req("GET", "/api/notifications", null, bob.token)).json.notifications;
check(
  "offline member gets persisted chat.message notification",
  bobNotifs.some((x) => x.type === "chat.message" && x.body.includes("are you there?")),
  `${bobNotifs.length} notifications`
);

// 11. Mark all read
await req("POST", "/api/notifications/read", null, bob.token);
const after = (await req("GET", "/api/notifications", null, bob.token)).json.notifications;
check("mark-all-read clears unread", after.every((x) => x.read === true));

sAlice.close();
console.log(failures === 0 ? "\nALL ORG SMOKE CHECKS PASSED" : `\n${failures} CHECKS FAILED`);
process.exit(failures === 0 ? 0 : 1);
