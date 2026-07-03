/**
 * Second-wave seeder — expands the acme.dev organization created by seed.ts:
 * 4 new hires, 3 new boards (~35 more cards), new channels/group/DMs, fresh
 * messages appended to the existing channels, and 3 more weeks of calendar.
 *
 * Run:  npm run seed:more -w liveboard-server
 * Safe: requires seed.ts to have run; refuses to run twice (checks hassan@).
 */
import { config } from "./config.js";
import { createStore } from "./store.js";
import { hashPassword } from "./auth.js";
import { newId } from "./ids.js";
import type {
  ActivityEntry,
  AppNotification,
  Board,
  Card,
  CardColor,
  CardPriority,
  Conversation,
  DirectMessage,
  OrgEvent,
} from "@liveboard/shared";

const ORG = "acme.dev";
const PASSWORD = "password123";
const HOUR = 3_600_000;
const DAY = 86_400_000;
const now = Date.now();

function at(dayOffset: number, hour: number, minute = 0): number {
  const d = new Date();
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hour, minute, 0, 0);
  return d.getTime();
}

const EXISTING = ["ali", "sara", "omar", "emma", "david", "fatima", "james", "zara"] as const;
const NEW_PEOPLE = [
  { key: "hassan", name: "Hassan Ali" },
  { key: "layla", name: "Layla Hussain" },
  { key: "noah", name: "Noah Brooks" },
  { key: "mia", name: "Mia Torres" },
] as const;

type Key = (typeof EXISTING)[number] | (typeof NEW_PEOPLE)[number]["key"];
const ids = {} as Record<Key, string>;
const names = {} as Record<Key, string>;

const AVATAR_COLORS = ["#22d3ee", "#a78bfa", "#f59e0b", "#fb7185", "#34d399", "#94a3b8"];
let colorSeq = 0;
const colors = {} as Record<Key, string>;
const nextColor = () => AVATAR_COLORS[colorSeq++ % AVATAR_COLORS.length]!;

/* ─── Compact builders (same shapes as seed.ts) ──────────── */

interface CardSpec {
  title: string;
  desc?: string;
  color?: CardColor;
  labels?: string[];
  priority?: CardPriority;
  due?: number;
  by: Key;
  assignees?: Key[];
  locked?: boolean;
  checklist?: [string, boolean][];
  comments?: [Key, string, number][];
  age?: number;
}

function makeCard(spec: CardSpec): Card {
  const createdAt = now - (spec.age ?? 6) * DAY - Math.floor(Math.random() * 8) * HOUR;
  return {
    id: newId("c", 10),
    title: spec.title,
    description: spec.desc ?? "",
    color: spec.color ?? "slate",
    labels: spec.labels ?? [],
    priority: spec.priority ?? "medium",
    dueDate: spec.due === undefined ? null : at(spec.due, 17),
    createdAt,
    updatedAt: createdAt + DAY,
    createdBy: names[spec.by],
    comments: (spec.comments ?? []).map(([who, text, dayOff]) => ({
      id: newId("cm", 8),
      author: names[who],
      authorColor: colors[who],
      text,
      createdAt: at(dayOff, 10 + Math.floor(Math.random() * 6)),
    })),
    checklist: (spec.checklist ?? []).map(([text, done]) => ({ id: newId("ck", 8), text, done })),
    assignees: (spec.assignees ?? []).map((k) => ids[k]),
    locked: spec.locked ?? false,
  };
}

function makeBoard(
  name: string,
  owner: Key,
  members: [Key, "editor" | "viewer"][],
  columns: { title: string; wip?: number; cards: CardSpec[] }[],
  ageDays: number
): Board {
  const cards: Record<string, Card> = {};
  const cols = columns.map((c) => ({
    id: newId("col", 8),
    title: c.title,
    cardIds: c.cards.map((s) => {
      const card = makeCard(s);
      cards[card.id] = card;
      return card.id;
    }),
    wipLimit: c.wip ?? null,
  }));
  const createdAt = now - ageDays * DAY;
  const activity: ActivityEntry[] = [
    {
      id: newId("a", 8),
      type: "board.created",
      actor: names[owner],
      actorColor: colors[owner],
      message: `created the board "${name}"`,
      ts: createdAt,
    },
    ...members.map(([k], i) => ({
      id: newId("a", 8),
      type: "member.joined" as const,
      actor: names[k],
      actorColor: colors[k],
      message: "joined the board",
      ts: createdAt + (i + 1) * HOUR,
    })),
  ];
  activity.sort((a, b) => b.ts - a.ts);
  return {
    id: newId("b", 10),
    name,
    version: 1,
    createdAt,
    ownerId: ids[owner],
    linkAccess: "none",
    members: {
      [ids[owner]]: { name: names[owner], role: "owner", addedAt: createdAt },
      ...Object.fromEntries(
        members.map(([k, role], i) => [
          ids[k],
          { name: names[k], role, addedAt: createdAt + (i + 1) * HOUR },
        ])
      ),
    },
    columns: cols,
    cards,
    activity,
  };
}

interface MsgSpec {
  who: Key;
  text: string;
  t: [number, number, number?];
  reactions?: [string, Key[]][];
}

function buildMessages(convId: string, specs: MsgSpec[]): DirectMessage[] {
  return specs
    .map((s) => ({
      id: newId("m", 10),
      convId,
      authorId: ids[s.who],
      authorName: names[s.who],
      text: s.text,
      attachment: null,
      reactions: Object.fromEntries(
        (s.reactions ?? []).map(([emoji, whos]) => [emoji, whos.map((k) => ids[k])])
      ),
      parentId: null,
      replyCount: 0,
      editedAt: null,
      deleted: false,
      ts: at(s.t[0], s.t[1], s.t[2] ?? Math.floor(Math.random() * 55)),
    }))
    .sort((a, b) => a.ts - b.ts);
}

function makeConv(
  kind: Conversation["kind"],
  name: string,
  topic: string,
  memberKeys: Key[],
  createdBy: Key,
  ageDays: number
): Conversation {
  return {
    id: newId("cv", 12),
    kind,
    name,
    topic,
    org: ORG,
    memberIds: memberKeys.map((k) => ids[k]),
    memberNames: Object.fromEntries(memberKeys.map((k) => [ids[k], names[k]])),
    createdBy: ids[createdBy],
    createdAt: now - ageDays * DAY,
    lastTs: 0,
    lastPreview: "",
  };
}

const CODE_ALPHABET = "abcdefghijkmnpqrstuvwxyz";
function meetCode(): string {
  const part = (n: number) =>
    Array.from({ length: n }, () => CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]).join("");
  return `${part(3)}-${part(4)}-${part(3)}`;
}

function makeEvent(
  title: string,
  by: Key,
  participants: Key[],
  dayOffset: number,
  hour: number,
  minute: number,
  durationMin: number
): OrgEvent {
  const all = [by, ...participants.filter((p) => p !== by)];
  return {
    id: newId("ev", 10),
    title,
    org: ORG,
    createdBy: ids[by],
    createdByName: names[by],
    participantIds: all.map((k) => ids[k]),
    participantNames: Object.fromEntries(all.map((k) => [ids[k], names[k]])),
    conversationId: null,
    meetingCode: meetCode(),
    startTs: at(dayOffset, hour, minute),
    durationMin,
    createdAt: at(dayOffset - 4, 9),
  };
}

/* ─── Main ───────────────────────────────────────────────── */

async function main() {
  if (!config.DATABASE_URL) {
    console.error("DATABASE_URL is not set — start the local stack and check server/.env");
    process.exit(1);
  }
  const store = await createStore(config.DATABASE_URL);

  // Resolve the first wave; require it, and bail if this wave already ran.
  for (const key of EXISTING) {
    const user = await store.getUserByEmail(`${key}@${ORG}`);
    if (!user) {
      console.error(`Missing ${key}@${ORG} — run "npm run seed -w liveboard-server" first.`);
      await store.close();
      process.exit(1);
    }
    ids[key] = user.id;
    names[key] = user.name;
    colors[key] = nextColor();
  }
  if (await store.getUserByEmail(`hassan@${ORG}`)) {
    console.log(`Already expanded (hassan@${ORG} exists) — nothing to do.`);
    await store.close();
    return;
  }

  /* New hires */
  const passHash = hashPassword(PASSWORD);
  for (const p of NEW_PEOPLE) {
    ids[p.key] = newId("u", 12);
    names[p.key] = p.name;
    colors[p.key] = nextColor();
    await store.createUser({
      id: ids[p.key],
      email: `${p.key}@${ORG}`,
      name: p.name,
      passHash,
      createdAt: now - 3 * DAY,
      role: "member",
      status: "active",
      statusText: "",
      title: "",
      avatarUrl: null,
      disabled: false,
    });
  }
  console.log(`✓ ${NEW_PEOPLE.length} new users (hassan, layla, noah, mia @${ORG})`);

  /* New boards */
  const mobile = makeBoard(
    "Mobile App v2",
    "david",
    [["ali", "editor"], ["noah", "editor"], ["zara", "editor"], ["mia", "viewer"]],
    [
      {
        title: "Backlog",
        cards: [
          { title: "Offline mode for boards", by: "david", labels: ["feature"], priority: "high", age: 8 },
          { title: "Push notification deep links", by: "noah", labels: ["notifications"], priority: "medium", age: 7 },
          { title: "Widget: today's tasks", by: "mia", labels: ["feature", "ios"], priority: "low", age: 5 },
          { title: "Haptics on drag & drop", by: "zara", labels: ["polish"], color: "violet", priority: "low", age: 4 },
          { title: "Android tablet layout", by: "noah", labels: ["android"], priority: "medium", age: 6 },
        ],
      },
      {
        title: "In progress",
        wip: 4,
        cards: [
          {
            title: "Biometric unlock",
            by: "david",
            assignees: ["david", "noah"],
            labels: ["security"],
            color: "amber",
            priority: "high",
            due: 3,
            age: 6,
            checklist: [["FaceID flow", true], ["Android BiometricPrompt", false], ["Fallback to PIN", false]],
          },
          {
            title: "Crash on board with 500+ cards",
            by: "noah",
            assignees: ["noah"],
            labels: ["bug", "perf"],
            color: "rose",
            priority: "urgent",
            due: 0,
            age: 2,
            locked: true,
            comments: [["david", "Repro: virtualize the column list, the flatlist blows up.", -1]],
          },
          { title: "In-app meeting join screen", by: "ali", assignees: ["ali"], labels: ["meetings"], color: "cyan", priority: "high", due: 4, age: 5 },
        ],
      },
      {
        title: "Review",
        cards: [
          { title: "New onboarding carousel", by: "zara", assignees: ["zara"], labels: ["design"], color: "violet", priority: "medium", due: 1, age: 7 },
          { title: "Share sheet: send card to chat", by: "noah", assignees: ["noah"], labels: ["feature"], priority: "medium", due: 2, age: 4 },
        ],
      },
      {
        title: "Done",
        cards: [
          { title: "Migrate to React Native 0.75", by: "david", assignees: ["david"], labels: ["infra"], color: "emerald", due: -4, age: 12 },
          { title: "Fix keyboard covering composer", by: "noah", labels: ["bug"], due: -6, age: 10 },
        ],
      },
    ],
    14
  );

  const support = makeBoard(
    "Customer Support",
    "fatima",
    [["ali", "editor"], ["mia", "editor"], ["layla", "editor"], ["emma", "viewer"]],
    [
      {
        title: "New tickets",
        cards: [
          { title: "SSO login loops for Okta tenant", by: "mia", assignees: ["mia"], labels: ["bug", "auth"], color: "rose", priority: "urgent", due: 0, age: 1, comments: [["fatima", "3 customers reporting — escalate to eng if not fixed today.", 0]] },
          { title: "Export board to PDF request", by: "layla", labels: ["feature-request"], priority: "low", age: 2 },
          { title: "Billing: double charge on annual plan", by: "mia", assignees: ["fatima"], labels: ["billing"], color: "amber", priority: "high", due: 1, age: 1 },
        ],
      },
      {
        title: "Investigating",
        wip: 3,
        cards: [
          { title: "Slow board load for 1k-card org", by: "fatima", assignees: ["fatima", "ali"], labels: ["perf"], priority: "high", due: 2, age: 4, checklist: [["Reproduce with seed org", true], ["Profile API", false]] },
          { title: "Meeting audio drops on Safari", by: "layla", assignees: ["layla"], labels: ["bug", "webrtc"], color: "rose", priority: "medium", due: 3, age: 3 },
        ],
      },
      {
        title: "Waiting on customer",
        cards: [
          { title: "CSV import mapping question", by: "mia", labels: ["question"], priority: "low", age: 5 },
        ],
      },
      {
        title: "Resolved",
        cards: [
          { title: "Password reset emails delayed", by: "fatima", assignees: ["fatima"], labels: ["email"], color: "emerald", due: -2, age: 6 },
          { title: "Dark mode contrast complaints", by: "layla", labels: ["design"], due: -5, age: 9 },
          { title: "Webhook signature docs unclear", by: "mia", labels: ["docs"], due: -7, age: 11 },
        ],
      },
    ],
    10
  );

  const infra = makeBoard(
    "Infrastructure Roadmap",
    "omar",
    [["david", "editor"], ["hassan", "editor"], ["ali", "editor"], ["fatima", "viewer"]],
    [
      {
        title: "Q3 goals",
        cards: [
          { title: "Multi-region failover plan", by: "omar", labels: ["reliability"], priority: "high", age: 9 },
          { title: "Zero-downtime deploys", by: "hassan", labels: ["ci/cd"], priority: "medium", age: 8 },
          { title: "Cost: right-size worker fleet", by: "david", labels: ["cost"], priority: "low", age: 6 },
        ],
      },
      {
        title: "In progress",
        wip: 3,
        cards: [
          {
            title: "Terraform the Redis + Postgres stack",
            by: "hassan",
            assignees: ["hassan"],
            labels: ["iac"],
            color: "amber",
            priority: "high",
            due: 5,
            age: 5,
            checklist: [["Module for Redis", true], ["Module for Postgres", true], ["Staging apply", false], ["Prod apply", false]],
          },
          { title: "Socket cluster load test (10k conns)", by: "omar", assignees: ["omar", "hassan"], labels: ["perf"], color: "cyan", priority: "high", due: 2, age: 4, comments: [["david", "Redis adapter held up great at 5k, pushing to 10k tonight.", -1]] },
        ],
      },
      {
        title: "Done",
        cards: [
          { title: "Centralized structured logging", by: "david", assignees: ["david"], labels: ["observability"], color: "emerald", due: -3, age: 10 },
          { title: "Nightly Postgres backups + restore drill", by: "hassan", assignees: ["hassan"], labels: ["reliability"], due: -1, age: 7 },
        ],
      },
    ],
    11
  );

  for (const b of [mobile, support, infra]) await store.saveBoard(b.id, b);
  const newCardCount = [mobile, support, infra].reduce((a, b) => a + Object.keys(b.cards).length, 0);
  console.log(`✓ 3 new boards, ${newCardCount} cards`);

  /* Add the new hires to the org-wide channels (#general, #random) */
  const aliConvs = await store.listConversationsForUser(ids.ali);
  const orgWide = aliConvs.filter((c) => c.kind === "channel" && ["general", "random"].includes(c.name));
  for (const conv of orgWide) {
    for (const p of NEW_PEOPLE) {
      if (!conv.memberIds.includes(ids[p.key])) {
        conv.memberIds.push(ids[p.key]);
        conv.memberNames[ids[p.key]] = names[p.key];
      }
    }
    await store.saveConversation(conv);
  }

  /* Fresh messages appended to existing channels */
  const appendSpecs: Record<string, MsgSpec[]> = {
    general: [
      { who: "ali", text: "Please welcome our new teammates: Hassan (infra), Layla & Mia (support), and Noah (mobile) 👋", t: [0, 13, 5], reactions: [["👋", ["sara", "omar", "emma", "david", "fatima", "james", "zara"]], ["🎉", ["hassan", "layla", "noah", "mia"]]] },
      { who: "hassan", text: "Excited to be here! Terraform PRs incoming 🛠️", t: [0, 13, 15] },
      { who: "mia", text: "Hi everyone! Ping me for anything support-related.", t: [0, 13, 22] },
      { who: "emma", text: "Reminder: launch go/no-go is this week — check the calendar.", t: [0, 14, 10] },
    ],
    engineering: [
      { who: "hassan", text: "Redis + Postgres are now fully Terraform'd in staging. Plan output in the PR.", t: [0, 13, 40], reactions: [["🔥", ["omar", "david"]]] },
      { who: "noah", text: "Found the 500-card crash: the column list isn't virtualized on Android. Fix in review.", t: [0, 14, 25] },
      { who: "omar", text: "Load test tonight at 10k sockets — expect staging to be noisy.", t: [0, 15, 0] },
    ],
    design: [
      { who: "zara", text: "Mobile onboarding carousel is in review — three screens, all tokens from the new palette.", t: [0, 13, 55] },
    ],
    random: [
      { who: "noah", text: "Hot take: dark mode should be the default everywhere.", t: [0, 14, 45], reactions: [["🌙", ["zara", "david", "hassan"]], ["🤔", ["emma"]]] },
      { who: "layla", text: "New-hire lunch on Friday — where are we going?", t: [0, 15, 20] },
    ],
  };
  let appended = 0;
  for (const conv of aliConvs) {
    const specs = appendSpecs[conv.name];
    if (!specs || conv.kind !== "channel") continue;
    const existing = await store.getMessages(conv.id);
    const fresh = buildMessages(conv.id, specs);
    const all = [...existing, ...fresh].sort((a, b) => a.ts - b.ts);
    await store.saveMessages(conv.id, all);
    const last = fresh.at(-1)!;
    conv.lastTs = Math.max(conv.lastTs, last.ts);
    conv.lastPreview = `${last.authorName}: ${last.text.slice(0, 80)}`;
    await store.saveConversation(conv);
    appended += fresh.length;
  }
  console.log(`✓ ${appended} new messages in existing channels`);

  /* New conversations */
  const supportCh = makeConv("channel", "support", "Customer escalations & triage", ["fatima", "mia", "layla", "ali", "emma"], "fatima", 3);
  const mobileCh = makeConv("channel", "mobile", "Mobile App v2 build-out", ["david", "noah", "zara", "ali", "mia"], "david", 3);
  const infraGroup = makeConv("group", "Infra on-call", "", ["omar", "david", "hassan", "ali"], "omar", 2);
  const dmFatima = makeConv("dm", "", "", ["ali", "fatima"], "fatima", 2);
  const dmHassan = makeConv("dm", "", "", ["ali", "hassan"], "hassan", 1);
  const dmJames = makeConv("dm", "", "", ["ali", "james"], "ali", 3);

  const newConvData: [Conversation, DirectMessage[]][] = [
    [supportCh, buildMessages(supportCh.id, [
      { who: "fatima", text: "Welcome Layla and Mia! Triage rota is pinned — new tickets land on the Customer Support board.", t: [-2, 9, 30] },
      { who: "mia", text: "The Okta SSO loop is our top ticket — 3 orgs affected.", t: [0, 10, 5], reactions: [["👀", ["ali", "fatima"]]] },
      { who: "layla", text: "Safari audio drop reproduced on 17.4, capturing WebRTC logs now.", t: [0, 11, 40] },
      { who: "fatima", text: "Weekly support review moved to Thursday 12:00 — invite updated.", t: [0, 14, 30] },
    ])],
    [mobileCh, buildMessages(mobileCh.id, [
      { who: "david", text: "Mobile App v2 board is live — grab tickets, GA target is end of quarter.", t: [-2, 10, 0], reactions: [["🚀", ["noah", "zara", "ali"]]] },
      { who: "noah", text: "RN 0.75 migration is done, startup is ~30% faster on Android.", t: [-1, 15, 20], reactions: [["⚡", ["david", "mia"]]] },
      { who: "zara", text: "Onboarding carousel screens are in Figma — feedback welcome before EOD.", t: [0, 12, 10] },
      { who: "ali", text: "Meeting join screen WIP — lobby with mic/cam toggles, same as web.", t: [0, 15, 35] },
    ])],
    [infraGroup, buildMessages(infraGroup.id, [
      { who: "omar", text: "This is the on-call room. Alerts pipe here first, then page.", t: [-1, 9, 0] },
      { who: "hassan", text: "Staging Terraform apply is clean ✅ prod window proposed for Monday 07:00.", t: [0, 12, 30], reactions: [["✅", ["omar", "david"]]] },
      { who: "david", text: "10k-socket load test starts 22:00 — I'll post graphs here.", t: [0, 15, 45] },
    ])],
    [dmFatima, buildMessages(dmFatima.id, [
      { who: "fatima", text: "Can you pair on the slow-board-load ticket? I suspect the tasks endpoint.", t: [0, 11, 15] },
      { who: "ali", text: "Yes — free after the product sync, bring the profile trace.", t: [0, 11, 25], reactions: [["🙏", ["fatima"]]] },
    ])],
    [dmHassan, buildMessages(dmHassan.id, [
      { who: "hassan", text: "Thanks for the warm welcome! Quick q — where do secrets for staging live?", t: [0, 13, 30] },
      { who: "ali", text: "Vault, under infra/staging. Omar can grant you access today.", t: [0, 13, 42] },
      { who: "hassan", text: "Got it, requested. Also sent you the failover doc for review.", t: [0, 15, 55] },
    ])],
    [dmJames, buildMessages(dmJames.id, [
      { who: "ali", text: "Northwind case study numbers look great — ok to quote the 40% figure?", t: [-1, 16, 10] },
      { who: "james", text: "Yes, they signed off in writing. Demo is scheduled with their team this week.", t: [-1, 16, 30] },
    ])],
  ];
  for (const [conv, msgs] of newConvData) {
    const last = msgs.at(-1)!;
    conv.lastTs = last.ts;
    conv.lastPreview = `${last.authorName}: ${last.text.slice(0, 80)}`;
    await store.saveConversation(conv);
    await store.saveMessages(conv.id, msgs);
  }
  console.log(`✓ 2 new channels, 1 group, 3 DMs — ${newConvData.reduce((a, [, m]) => a + m.length, 0)} messages`);

  /* Read state: merge, keep believable unread pockets for Ali */
  const allNewIds = new Set(newConvData.map(([c]) => c.id));
  const aliReads = await store.getReads(ids.ali);
  for (const [conv, msgs] of newConvData) {
    // Ali has read everything except the newest message in a few rooms.
    if ([supportCh.id, dmHassan.id, infraGroup.id].includes(conv.id))
      aliReads[conv.id] = msgs.at(-2)?.ts ?? 0;
    else aliReads[conv.id] = conv.lastTs;
  }
  await store.saveReads(ids.ali, aliReads);
  for (const key of [...EXISTING, ...NEW_PEOPLE.map((p) => p.key)] as Key[]) {
    if (key === "ali") continue;
    const reads = await store.getReads(ids[key]);
    const convs = await store.listConversationsForUser(ids[key]);
    for (const c of convs) if (allNewIds.has(c.id) || reads[c.id] === undefined) reads[c.id] = c.lastTs;
    await store.saveReads(ids[key], reads);
  }

  /* More calendar: two weeks back, three weeks ahead */
  const events: OrgEvent[] = [
    // Deeper past
    makeEvent("Sprint 42 planning", "omar", ["ali", "david", "fatima", "james"], -9, 11, 0, 60),
    makeEvent("Q2 board review", "ali", ["sara", "omar", "emma"], -8, 15, 0, 60),
    makeEvent("Design tokens workshop", "sara", ["zara", "emma", "ali"], -6, 13, 0, 90),
    makeEvent("Support triage sync", "fatima", ["mia", "layla", "ali"], -2, 12, 0, 30),
    // This week & next
    makeEvent("New-hire onboarding", "emma", ["hassan", "layla", "noah", "mia", "ali"], 1, 9, 0, 60),
    makeEvent("Weekly support review", "fatima", ["mia", "layla", "ali", "emma"], 1, 12, 0, 30),
    makeEvent("Mobile v2 kickoff", "david", ["noah", "zara", "ali", "mia"], 2, 11, 0, 45),
    makeEvent("Terraform prod apply window", "hassan", ["omar", "david", "ali"], 4, 7, 0, 90),
    makeEvent("1:1 Ali / Hassan", "ali", ["hassan"], 5, 10, 0, 30),
    makeEvent("Customer webinar: v2 preview", "emma", ["ali", "sara", "james"], 7, 17, 0, 60),
    // Further out
    makeEvent("Sprint 44 planning", "omar", ["ali", "david", "fatima", "james", "hassan"], 11, 11, 0, 60),
    makeEvent("Mobile v2 beta review", "david", ["noah", "zara", "ali", "mia"], 14, 14, 0, 45),
    makeEvent("Monthly all-hands", "ali", ["sara", "omar", "emma", "david", "fatima", "james", "zara", "hassan", "layla", "noah", "mia"], 20, 16, 0, 60),
  ];
  for (const e of events) await store.saveEvent(e);
  console.log(`✓ ${events.length} more calendar events (−9d … +20d)`);

  /* More notifications for Ali */
  const aliNotifications = await store.getNotifications(ids.ali);
  const extra: AppNotification[] = [
    {
      id: newId("n"), type: "chat.message", read: false, ts: at(0, 15, 55),
      title: "Hassan Ali sent you a message",
      body: "Also sent you the failover doc for review.",
      link: `/messages?c=${dmHassan.id}`,
    },
    {
      id: newId("n"), type: "board.invite", read: false, ts: at(0, 12, 45),
      title: `Fatima Noor added you to "Customer Support"`,
      body: "as editor",
      link: `/board/${support.id}`,
    },
    {
      id: newId("n"), type: "event.invite", read: false, ts: at(0, 10, 30),
      title: `Emma Wilson invited you to "New-hire onboarding"`,
      body: "Tomorrow · 60 min",
      link: "/calendar",
    },
    {
      id: newId("n"), type: "chat.group", read: true, ts: at(-1, 9, 5),
      title: `Omar Farooq added you to "Infra on-call"`,
      body: "Alerts pipe here first, then page.",
      link: `/messages?c=${infraGroup.id}`,
    },
  ];
  const merged = [...extra, ...aliNotifications].sort((a, b) => b.ts - a.ts).slice(0, 50);
  await store.saveNotifications(ids.ali, merged);
  console.log("✓ 4 more notifications for Ali (3 unread)");

  await store.close();
  console.log("\nExpansion complete. New accounts (password: " + PASSWORD + "):");
  for (const p of NEW_PEOPLE) console.log(`  ${p.key}@${ORG}  (${p.name})`);
}

main().catch((err) => {
  console.error("Seed expansion failed:", err);
  process.exit(1);
});
