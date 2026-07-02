/* Live smoke test for the Today dashboard API (/api/me/tasks). Run from web/: node smoke-today.mjs */
import { io } from "socket.io-client";

const API = "http://localhost:4000";
const run = Date.now().toString(36);
let failures = 0;

function check(label, ok, extra = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${extra ? ` — ${extra}` : ""}`);
  if (!ok) failures += 1;
}

async function post(path, body, token) {
  const res = await fetch(`${API}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

async function get(path, token) {
  const res = await fetch(`${API}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

function connect(token, name) {
  return new Promise((resolve, reject) => {
    const socket = io(API, { auth: { token }, transports: ["websocket"] });
    socket.on("connect", () => resolve(socket));
    socket.on("connect_error", reject);
    setTimeout(() => reject(new Error("connect timeout")), 5000);
    socket.data = { name };
  });
}

function join(socket, boardId) {
  return new Promise((resolve, reject) => {
    socket.once("board:state", resolve);
    socket.once("server:error", (e) => reject(new Error(`${e.code}: ${e.message}`)));
    socket.emit("board:join", { boardId, user: { name: socket.data.name, color: "#22d3ee" } });
    setTimeout(() => reject(new Error("join timeout")), 5000);
  });
}

async function act(socket, event, payload) {
  await new Promise((r) => setTimeout(r, 350));
  return new Promise((resolve) => {
    const done = (kind) => (data) => {
      socket.off("board:state", onState);
      socket.off("server:error", onErr);
      resolve({ kind, data });
    };
    const onState = done("state");
    const onErr = done("error");
    socket.once("board:state", onState);
    socket.once("server:error", onErr);
    socket.emit(event, payload);
    setTimeout(done("timeout"), 4000);
  });
}

// 1. Account + board
const me = (await post("/api/auth/register", { name: "Dash", email: `dash-${run}@t.io`, password: "password123" })).json;
check("register account", !!me.token);

const boardRes = (await post("/api/boards", { name: "Today smoke" }, me.token)).json;
check("create board", !!boardRes.id);

// 2. Empty tasks list initially
let tasks = (await get("/api/me/tasks", me.token)).json.tasks;
check("tasks empty at first", Array.isArray(tasks) && tasks.length === 0);

// 3. Create a card, assign it to me, give it a due date
const socket = await connect(me.token, "Dash");
const state = await join(socket, boardRes.id);
const colId = state.columns[0].id;

let r = await act(socket, "card:create", { columnId: colId, title: "Finish the dashboard" });
check("create card", r.kind === "state");
const cardId = Object.values(r.data.cards).find((c) => c.title === "Finish the dashboard")?.id;

r = await act(socket, "card:assign", { cardId, userId: me.account.id });
check("assign card to self", r.kind === "state");

const due = Date.now() + 3600_000;
r = await act(socket, "card:update", { cardId, patch: { dueDate: due, priority: "high" } });
check("set due date + priority", r.kind === "state");

// 4. Tasks list now surfaces the card, with board + column context
tasks = (await get("/api/me/tasks", me.token)).json.tasks;
check("task appears in /api/me/tasks", tasks.length === 1);
const t = tasks[0] ?? {};
check(
  "task carries full context",
  t.title === "Finish the dashboard" &&
    t.boardName === "Today smoke" &&
    t.due === due &&
    t.priority === "high" &&
    typeof t.columnTitle === "string"
);

// 5. Unauthenticated access is rejected
const anon = await get("/api/me/tasks");
check("anonymous request rejected", anon.status === 401);

socket.disconnect();
console.log(failures === 0 ? "\nALL PASS" : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
