/* Live smoke test for task assignment + card locking. Run from web/: node smoke-assign.mjs */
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

function connect(token, name, color) {
  return new Promise((resolve, reject) => {
    const socket = io(API, { auth: { token }, transports: ["websocket"] });
    socket.on("connect", () => resolve(socket));
    socket.on("connect_error", reject);
    setTimeout(() => reject(new Error("connect timeout")), 5000);
    socket.data = { name, color };
  });
}

function join(socket, boardId) {
  return new Promise((resolve, reject) => {
    socket.once("board:state", resolve);
    socket.once("server:error", (e) => reject(new Error(`${e.code}: ${e.message}`)));
    socket.emit("board:join", {
      boardId,
      user: { name: socket.data.name, color: socket.data.color },
    });
    setTimeout(() => reject(new Error("join timeout")), 5000);
  });
}

/** Emit an event and resolve with either the next board:state or server:error.
 * Waits first so broadcasts from the previous step (sent to every socket in the
 * room) are not mistaken for the response to this one. */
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

// 1. Accounts: owner + two editors
const owner = (await post("/api/auth/register", { name: "Owner", email: `own-${run}@t.io`, password: "password123" })).json;
const ed1 = (await post("/api/auth/register", { name: "Alice", email: `a-${run}@t.io`, password: "password123" })).json;
const ed2 = (await post("/api/auth/register", { name: "Bob", email: `b-${run}@t.io`, password: "password123" })).json;
check("register 3 accounts", !!(owner.token && ed1.token && ed2.token));

// 2. Board + direct invites
const boardRes = (await post("/api/boards", { name: "Assign smoke" }, owner.token)).json;
const boardId = boardRes.id;
check("create board", !!boardId);
const inv1 = await post(`/api/boards/${boardId}/invites`, { role: "editor", email: `a-${run}@t.io` }, owner.token);
const inv2 = await post(`/api/boards/${boardId}/invites`, { role: "editor", email: `b-${run}@t.io` }, owner.token);
check("invite both editors", inv1.status === 201 && inv2.status === 201);

// 3. Sockets
const sOwner = await connect(owner.token, "Owner", "#22d3ee");
const sAlice = await connect(ed1.token, "Alice", "#a78bfa");
const sBob = await connect(ed2.token, "Bob", "#f472b6");
const state = await join(sOwner, boardId);
await join(sAlice, boardId);
await join(sBob, boardId);
const cardId = state.columns[0].cardIds[0];
check("all joined, seed card found", !!cardId);

// 4. Owner assigns Alice
let r = await act(sOwner, "card:assign", { cardId, userId: ed1.account.id });
check("owner assigns Alice", r.kind === "state" && r.data.cards[cardId].assignees.includes(ed1.account.id));

// 5. Alice (editor) cannot assign Bob
r = await act(sAlice, "card:assign", { cardId, userId: ed2.account.id });
check("editor cannot assign someone else", r.kind === "error" && r.data.code === "forbidden", r.data.message ?? "");

// 6. Bob claims the task himself
r = await act(sBob, "card:assign", { cardId, userId: ed2.account.id });
check("editor can claim a task", r.kind === "state" && r.data.cards[cardId].assignees.includes(ed2.account.id));

// 7. Bob releases it, Alice locks the card
r = await act(sBob, "card:unassign", { cardId, userId: ed2.account.id });
check("editor releases own assignment", r.kind === "state" && !r.data.cards[cardId].assignees.includes(ed2.account.id));
r = await act(sAlice, "card:set-lock", { cardId, locked: true });
check("assignee locks the card", r.kind === "state" && r.data.cards[cardId].locked === true);

// 8. Bob (non-assignee) is blocked from editing/moving the locked card
r = await act(sBob, "card:update", { cardId, patch: { title: "hijacked" } });
check("locked card blocks non-assignee edit", r.kind === "error" && r.data.code === "locked", r.data.message ?? "");
const col2 = state.columns[1].id;
r = await act(sBob, "card:move", { cardId, from: state.columns[0].id, to: col2, index: 0 });
check("locked card blocks non-assignee move", r.kind === "error" && r.data.code === "locked");

// 9. Alice (assignee) and owner can still edit
r = await act(sAlice, "card:update", { cardId, patch: { title: "Alice owns this" } });
check("assignee edits locked card", r.kind === "state" && r.data.cards[cardId].title === "Alice owns this");
r = await act(sOwner, "card:update", { cardId, patch: { description: "owner override" } });
check("owner edits locked card", r.kind === "state");

// 10. Bob cannot unlock; owner can
r = await act(sBob, "card:set-lock", { cardId, locked: false });
check("non-assignee cannot unlock", r.kind === "error" && r.data.code === "forbidden");
r = await act(sOwner, "card:set-lock", { cardId, locked: false });
check("owner unlocks", r.kind === "state" && r.data.cards[cardId].locked === false);

// 11. Removing Alice strips her assignment
r = await act(sOwner, "member:remove", { userId: ed1.account.id });
check("removing member strips assignment", r.kind === "state" && r.data.cards[cardId].assignees.length === 0);

sOwner.close(); sAlice.close(); sBob.close();
console.log(failures === 0 ? "\nALL SMOKE CHECKS PASSED" : `\n${failures} CHECKS FAILED`);
process.exit(failures === 0 ? 0 : 1);
