/* Live smoke test: Slack-style chat — channels, threads, edit/delete,
 * mentions, presence, unread counts, typing, search.
 * Run from web/: node smoke-slack.mjs */
import { io } from "socket.io-client";

const API = "http://localhost:4000";
const run = Date.now().toString(36);
const ORG = `slack-${run}.com`;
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

function waitFor(socket, event, ms = 4000) {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms);
    socket.once(event, (data) => {
      clearTimeout(t);
      resolve(data);
    });
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Setup: two same-org accounts
const a = (await req("POST", "/api/auth/register", { name: "Ana", email: `ana@${ORG}`, password: "password123" })).json;
const b = (await req("POST", "/api/auth/register", { name: "Ben", email: `ben@${ORG}`, password: "password123" })).json;
const sA = await connect(a.token);
await sleep(250);

// 1. Presence: Ben sees Ana online when he connects; org:presence fires live
const sB = await connect(b.token);
await sleep(300);
let people = (await req("GET", "/api/org/people", null, b.token)).json.people;
check("presence: Ana shows online in directory", people.find((p) => p.name === "Ana")?.online === true);

// 2. Channels: Ana creates #general; Ben browses and joins
const chan = (await req("POST", "/api/conversations", { kind: "channel", name: "general", topic: "Company wide" }, a.token)).json;
check("channel created", chan.conversation?.kind === "channel" && chan.conversation.name === "general");
const convId = chan.conversation.id;

const dup = await req("POST", "/api/conversations", { kind: "channel", name: "general" }, b.token);
check("duplicate channel name rejected", dup.status === 409);

let channels = (await req("GET", "/api/channels", null, b.token)).json.channels;
check("Ben can browse channels before joining", channels.some((c) => c.name === "general" && !c.joined));
const joined = await req("POST", `/api/conversations/${convId}/join`, null, b.token);
check("Ben joins #general", joined.status === 200 && joined.json.conversation.memberIds.length === 2);

// 3. Mentions: Ana posts with @Ben — Ben gets the message and a mention notification
const benMsg = waitFor(sB, "dm:new");
const benNotify = waitFor(sB, "notify:new");
sA.emit("dm:send", { convId, text: "Welcome @Ben — check *this* out" });
const m1 = await benMsg;
check("channel message delivered", m1?.text.includes("@Ben"));
const n1 = await benNotify;
check("mention notification (even while online)", n1?.type === "chat.mention", n1?.type ?? "none");

// 4. Threads: Ben replies in a thread; parent replyCount updates live for Ana
const anaUpdate = waitFor(sA, "dm:update");
const anaReply = waitFor(sA, "dm:new");
const anaReplyNotify = waitFor(sA, "notify:new");
sB.emit("dm:send", { convId, text: "On it!", parentId: m1.id });
const reply = await anaReply;
check("thread reply carries parentId", reply?.parentId === m1.id);
const updated = await anaUpdate;
check("parent replyCount incremented", updated?.id === m1.id && updated.replyCount === 1);
const rn1 = await anaReplyNotify;
check("thread reply notifies parent author", rn1?.type === "chat.reply", rn1?.type ?? "none");

// 4b. Reactions: Ana reacts to Ben's reply — Ben gets a reaction notification
const benReactNotify = waitFor(sB, "notify:new");
sA.emit("dm:react", { convId, messageId: reply.id, emoji: "🎉" });
const rn2 = await benReactNotify;
check(
  "reaction notifies message author",
  rn2?.type === "chat.reaction" && rn2.title.includes("🎉"),
  rn2?.type ?? "none"
);

// 4c. @channel pings every member with a mention notification
const benChanNotify = waitFor(sB, "notify:new");
sA.emit("dm:send", { convId, text: "@channel standup in 5" });
const cn = await benChanNotify;
check("@channel notifies members", cn?.type === "chat.mention", cn?.type ?? "none");

// 5. Unread: thread replies don't bump unread; top-level messages do
sA.emit("dm:send", { convId, text: "Second top-level" });
await sleep(400);
let convs = (await req("GET", "/api/conversations", null, b.token)).json;
check("unread counts top-level only", convs.unread?.[convId] >= 1, JSON.stringify(convs.unread));

// 5b. "All unread" view groups the actual unread messages
const unreadView = (await req("GET", "/api/me/unread", null, b.token)).json.groups;
check(
  "all-unread view groups messages",
  unreadView?.some((g) => g.convId === convId && g.messages.some((m) => m.text.includes("Second top-level")))
);

// 5c. "Threads" view lists threads I'm part of
const threadsA = (await req("GET", "/api/me/threads", null, a.token)).json.threads;
check("threads view lists Ana's thread", threadsA?.some((t) => t.parent.id === m1.id && t.replies.length === 1));
const threadsB = (await req("GET", "/api/me/threads", null, b.token)).json.threads;
check("threads view lists Ben's thread (he replied)", threadsB?.some((t) => t.parent.id === m1.id));

// 5d. "Mentions & reactions" view surfaces the @Ben mention
const mentionsB = (await req("GET", "/api/me/mentions", null, b.token)).json.items;
check("mentions view lists @Ben mention", mentionsB?.some((i) => i.kind === "mention" && i.message.id === m1.id));

await req("POST", `/api/conversations/${convId}/read`, null, b.token);
convs = (await req("GET", "/api/conversations", null, b.token)).json;
check("read marker clears unread", !convs.unread?.[convId]);

// 6. Edit: Ana edits her message; Ben sees editedAt
const benEdit = waitFor(sB, "dm:update");
sA.emit("dm:edit", { convId, messageId: m1.id, text: "Welcome @Ben — edited!" });
const e1 = await benEdit;
check("edit broadcast with editedAt", e1?.id === m1.id && e1.editedAt !== null && e1.text.includes("edited"));

// 7. Only the author can edit
const benErr = waitFor(sB, "server:error");
sB.emit("dm:edit", { convId, messageId: m1.id, text: "hijack" });
const err = await benErr;
check("non-author edit rejected", err?.code === "forbidden", err?.code ?? "none");

// 8. Delete: tombstone, thread survives
const benDel = waitFor(sB, "dm:update");
sA.emit("dm:delete", { convId, messageId: m1.id });
const d1 = await benDel;
check("delete tombstones the message", d1?.deleted === true && d1.text === "" && d1.replyCount === 1);

// 9. Typing indicator relays
const benTyping = waitFor(sB, "dm:typing");
sA.emit("dm:typing", { convId });
const t1 = await benTyping;
check("typing indicator delivered", t1?.convId === convId && t1.name === "Ana");

// 10. Search finds messages across conversations
const found = (await req("GET", "/api/messages/search?q=top-level", null, a.token)).json.results;
check("message search hits", found?.some((r) => r.message.text.includes("Second top-level")));

// 11. Leave channel
const left = await req("POST", `/api/conversations/${convId}/leave`, null, b.token);
check("Ben leaves #general", left.status === 200);
channels = (await req("GET", "/api/channels", null, b.token)).json.channels;
check("directory shows him not joined", channels.some((c) => c.id === convId && !c.joined));

// 12. Meetings: create by code, look up, busy presence while inside
const meet = (await req("POST", "/api/meetings", { title: "Standup" }, a.token)).json.meeting;
check("meeting created with code", /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(meet?.code ?? ""), meet?.code);
const lookup = await req("GET", `/api/meetings/${meet.code}`, null, b.token);
check("meeting lookup by code", lookup.status === 200 && lookup.json.meeting?.title === "Standup");
const badLookup = await req("GET", "/api/meetings/xxx-nope-xxx", null, b.token);
check("unknown meeting code -> 404", badLookup.status === 404);

const benBusy = waitFor(sB, "org:presence");
sA.emit("call:join", { convId: meet.code });
const busyEvt = await benBusy;
check("busy presence broadcast on meeting join", busyEvt?.busy === true, JSON.stringify(busyEvt));
people = (await req("GET", "/api/org/people", null, b.token)).json.people;
check("directory shows Ana in a meeting", people.find((p) => p.name === "Ana")?.busy === true);

const benFree = waitFor(sB, "org:presence");
sA.emit("call:leave", { convId: meet.code });
const freeEvt = await benFree;
check("busy cleared on meeting leave", freeEvt?.busy === false, JSON.stringify(freeEvt));

// 13. Instant meeting invites notify the invitees
const benInvite = waitFor(sB, "notify:new");
await req("POST", "/api/meetings", { title: "Quick sync", inviteIds: [b.account.id] }, a.token);
const inv = await benInvite;
check(
  "meeting invite notifies invitee",
  inv?.type === "call.started" && inv.link.startsWith("/meet/"),
  JSON.stringify(inv)
);

// 14. Scheduled events carry a meeting room code and do NOT create a group chat
const convsBefore = (await req("GET", "/api/conversations", null, b.token)).json.conversations.length;
const evt = (
  await req(
    "POST",
    "/api/events",
    {
      title: "Planning",
      startTs: Date.now() + 3_600_000,
      durationMin: 30,
      participantIds: [b.account.id],
    },
    a.token
  )
).json.event;
check("event gets a meeting room code", /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(evt?.meetingCode ?? ""));
check("event has no auto-created chat group", evt?.conversationId == null, evt?.conversationId);
const convsAfter = (await req("GET", "/api/conversations", null, b.token)).json.conversations.length;
check("no new conversation appeared for invitee", convsAfter === convsBefore, `${convsBefore} -> ${convsAfter}`);

// 14. Presence offline after disconnect
sA.disconnect();
await sleep(400);
people = (await req("GET", "/api/org/people", null, b.token)).json.people;
check("presence: Ana offline after disconnect", people.find((p) => p.name === "Ana")?.online === false);

sB.disconnect();
console.log(failures === 0 ? "\nALL PASS" : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
