/* Live smoke test: file sharing, emoji reactions, call signaling relay.
 * Run from web/: node smoke-chat.mjs */
import { io } from "socket.io-client";

const API = "http://localhost:4000";
const run = Date.now().toString(36);
const ORG = `chat-${run}.com`;
let failures = 0;

function check(label, ok, extra = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${extra ? ` — ${extra}` : ""}`);
  if (!ok) failures += 1;
}

async function req(method, path, body, token, rawBody) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(rawBody
        ? { "Content-Type": "application/octet-stream", "X-File-Mime": "image/png" }
        : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: rawBody ?? (body ? JSON.stringify(body) : undefined),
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

function waitFor(socket, event, ms = 4000) {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms);
    socket.once(event, (data) => {
      clearTimeout(t);
      resolve(data);
    });
  });
}

// Setup: two same-org accounts + a DM
const a = (await req("POST", "/api/auth/register", { name: "Ana", email: `ana@${ORG}`, password: "password123" })).json;
const b = (await req("POST", "/api/auth/register", { name: "Ben", email: `ben@${ORG}`, password: "password123" })).json;
const sA = await connect(a.token);
const sB = await connect(b.token);
const dm = (await req("POST", "/api/conversations", { kind: "dm", userId: b.account.id }, a.token)).json;
const convId = dm.conversation.id;
check("setup: accounts + DM", !!convId);

// 1. Upload a fake PNG and share it
const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const up = await req("POST", `/api/upload?name=team photo.png`, null, a.token, pngBytes);
check(
  "file upload returns attachment",
  up.status === 201 && up.json.attachment?.url.startsWith("/uploads/") && up.json.attachment.mime === "image/png",
  up.json.attachment?.url ?? JSON.stringify(up.json)
);
const fileRes = await fetch(`${API}${up.json.attachment.url}`);
check("uploaded file is served back", fileRes.status === 200 && (await fileRes.arrayBuffer()).byteLength === pngBytes.length);

// 2. Send it as a message; Ben receives it live with the attachment
const benMsg = waitFor(sB, "dm:new");
sA.emit("dm:send", { convId, text: "", attachment: up.json.attachment });
const msg = await benMsg;
check(
  "attachment message delivered live",
  msg?.attachment?.url === up.json.attachment.url && msg.attachment.name === "team photo.png",
  msg?.attachment?.name ?? "no message"
);

// 3. Reject spoofed external attachment URLs
const errWait = waitFor(sA, "server:error");
sA.emit("dm:send", { convId, text: "", attachment: { url: "https://evil.example/x.png", name: "x", size: 1, mime: "image/png" } });
const err = await errWait;
check("external attachment URL rejected", err?.code === "invalid", err?.code ?? "no error");

// 4. Emoji reactions: Ben reacts, both get the update; toggle removes
const anaReact = waitFor(sA, "dm:react");
sB.emit("dm:react", { convId, messageId: msg.id, emoji: "🔥" });
const r1 = await anaReact;
check("reaction broadcast to both sides", r1?.messageId === msg.id && r1.reactions["🔥"]?.includes(b.account.id));
const anaReact2 = waitFor(sA, "dm:react");
sB.emit("dm:react", { convId, messageId: msg.id, emoji: "🔥" });
const r2 = await anaReact2;
check("reacting again toggles it off", r2 !== null && !("🔥" in r2.reactions));

// 5. Calls: Ana joins, Ben gets a call.started notification + live count
const benNotify = waitFor(sB, "notify:new");
const benCount = waitFor(sB, "call:count");
sA.emit("call:join", { convId });
const roster = await waitFor(sA, "call:peers");
check("first joiner gets empty roster", roster?.convId === convId && roster.peers.length === 0);
const n = await benNotify;
check("call.started notification delivered", n?.type === "call.started" && n.title.includes("Ana"), n?.title ?? "none");
const c1 = await benCount;
check("live participant count broadcast", c1?.convId === convId && c1.count === 1);

// 6. Ben joins: gets Ana in roster; Ana gets peer-joined; signaling relays both ways
const anaPeerJoined = waitFor(sA, "call:peer-joined");
sB.emit("call:join", { convId });
const rosterB = await waitFor(sB, "call:peers");
check("second joiner sees existing peer", rosterB?.peers.length === 1 && rosterB.peers[0].name === "Ana");
const joined = await anaPeerJoined;
check("existing peer notified of newcomer", joined?.peer.name === "Ben");

const benSignal = waitFor(sB, "call:signal");
// Ana signals to Ben — his socket id came from her call:peer-joined event
sA.emit("call:signal", { convId, to: joined.peer.id, data: { kind: "offer", sdp: "v=0 fake-sdp" } });
const sig = await benSignal;
check("offer relayed to the right peer", sig?.data?.kind === "offer" && sig.from === sA.id, sig?.data?.kind ?? "none");

// 7. Leave: Ben gets peer-left and count drops to 0 after both leave
const benLeft = waitFor(sB, "call:peer-left");
sA.emit("call:leave", { convId });
check("peer-left delivered", (await benLeft)?.id === sA.id);
sB.emit("call:leave", { convId });
await new Promise((r) => setTimeout(r, 300));

// 8. Non-member cannot join a call
const outsider = (await req("POST", "/api/auth/register", { name: "Out", email: `out@other-${run}.io`, password: "password123" })).json;
const sO = await connect(outsider.token);
const oErr = waitFor(sO, "server:error");
sO.emit("call:join", { convId });
check("non-member blocked from call", (await oErr)?.code === "not_found");

sA.close(); sB.close(); sO.close();
console.log(failures === 0 ? "\nALL CHAT SMOKE CHECKS PASSED" : `\n${failures} CHECKS FAILED`);
process.exit(failures === 0 ? 0 : 1);
