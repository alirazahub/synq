/**
 * Demo data seeder — fills the database with a realistic organization:
 * 8 users, 4 boards full of tasks (overdue, due today, due later), channels,
 * group chats and DMs with threads/reactions/mentions, a calendar of past and
 * future meetings, and notifications with unread state.
 *
 * Run:  npm run seed -w liveboard-server
 * Safe: refuses to run twice (checks for ali@acme.dev).
 *
 * Sign in afterwards with any of the seeded accounts — password for all:
 *   password123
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
  ChecklistItem,
  Column,
  Comment,
  Conversation,
  DirectMessage,
  OrgEvent,
} from "@liveboard/shared";

const ORG = "acme.dev";
const PASSWORD = "password123";

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;
const now = Date.now();

/** Timestamp at (today + dayOffset) hh:mm local time. Negative = past. */
function at(dayOffset: number, hour: number, minute = 0): number {
  const d = new Date();
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hour, minute, 0, 0);
  return d.getTime();
}

/* ─── People ─────────────────────────────────────────────── */

const PEOPLE = [
  { key: "ali", name: "Ali Raza", email: `ali@${ORG}` },
  { key: "sara", name: "Sara Khan", email: `sara@${ORG}` },
  { key: "omar", name: "Omar Farooq", email: `omar@${ORG}` },
  { key: "emma", name: "Emma Wilson", email: `emma@${ORG}` },
  { key: "david", name: "David Chen", email: `david@${ORG}` },
  { key: "fatima", name: "Fatima Noor", email: `fatima@${ORG}` },
  { key: "james", name: "James Miller", email: `james@${ORG}` },
  { key: "zara", name: "Zara Ahmed", email: `zara@${ORG}` },
] as const;

type PersonKey = (typeof PEOPLE)[number]["key"];
const ids = {} as Record<PersonKey, string>;
const names = {} as Record<PersonKey, string>;
for (const p of PEOPLE) {
  ids[p.key] = newId("u", 12);
  names[p.key] = p.name;
}

const AVATAR_COLORS = ["#22d3ee", "#a78bfa", "#f59e0b", "#fb7185", "#34d399", "#94a3b8"];
const colorOf = (key: PersonKey) =>
  AVATAR_COLORS[PEOPLE.findIndex((p) => p.key === key) % AVATAR_COLORS.length]!;

/* ─── Board helpers ──────────────────────────────────────── */

interface CardSpec {
  title: string;
  desc?: string;
  color?: CardColor;
  labels?: string[];
  priority?: CardPriority;
  /** day offset for the due date; undefined = no due date */
  due?: number;
  by: PersonKey;
  assignees?: PersonKey[];
  locked?: boolean;
  checklist?: [string, boolean][];
  comments?: [PersonKey, string, number][]; // author, text, dayOffset
  /** created this many days ago (default 7) */
  age?: number;
}

function makeCard(spec: CardSpec): Card {
  const createdAt = now - (spec.age ?? 7) * DAY - Math.floor(Math.random() * 6) * HOUR;
  const checklist: ChecklistItem[] = (spec.checklist ?? []).map(([text, done]) => ({
    id: newId("ck", 8),
    text,
    done,
  }));
  const comments: Comment[] = (spec.comments ?? []).map(([who, text, dayOff]) => ({
    id: newId("cm", 8),
    author: names[who],
    authorColor: colorOf(who),
    text,
    createdAt: at(dayOff, 11 + Math.floor(Math.random() * 5)),
  }));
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
    comments,
    checklist,
    assignees: (spec.assignees ?? []).map((k) => ids[k]),
    locked: spec.locked ?? false,
  };
}

function makeBoard(
  name: string,
  owner: PersonKey,
  members: [PersonKey, "editor" | "viewer"][],
  columns: { title: string; wip?: number; cards: CardSpec[] }[],
  ageDays: number
): Board {
  const cards: Record<string, Card> = {};
  const cols: Column[] = columns.map((c) => {
    const cardIds = c.cards.map((spec) => {
      const card = makeCard(spec);
      cards[card.id] = card;
      return card.id;
    });
    return { id: newId("col", 8), title: c.title, cardIds, wipLimit: c.wip ?? null };
  });
  const createdAt = now - ageDays * DAY;
  const activity: ActivityEntry[] = [
    {
      id: newId("a", 8),
      type: "board.created",
      actor: names[owner],
      actorColor: colorOf(owner),
      message: `created the board "${name}"`,
      ts: createdAt,
    },
    ...members.map(([k], i) => ({
      id: newId("a", 8),
      type: "member.joined" as const,
      actor: names[k],
      actorColor: colorOf(k),
      message: "joined the board",
      ts: createdAt + (i + 1) * 2 * HOUR,
    })),
    {
      id: newId("a", 8),
      type: "card.moved" as const,
      actor: names[owner],
      actorColor: colorOf(owner),
      message: "moved a card to In progress",
      ts: now - 5 * HOUR,
    },
  ];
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
          { name: names[k], role, addedAt: createdAt + (i + 1) * 2 * HOUR },
        ])
      ),
    },
    columns: cols,
    cards,
    activity: activity.sort((a, b) => b.ts - a.ts),
  };
}

/* ─── Messaging helpers ──────────────────────────────────── */

interface MsgSpec {
  who: PersonKey;
  text: string;
  /** ts as [dayOffset, hour, minute] */
  t: [number, number, number?];
  reactions?: [string, PersonKey[]][];
  /** index (in the same conversation array) of the parent message */
  replyTo?: number;
  edited?: boolean;
}

function buildMessages(convId: string, specs: MsgSpec[]): DirectMessage[] {
  const out: DirectMessage[] = [];
  for (const s of specs) {
    const ts = at(s.t[0], s.t[1], s.t[2] ?? Math.floor(Math.random() * 50));
    const parent = s.replyTo !== undefined ? out[s.replyTo] : undefined;
    const m: DirectMessage = {
      id: newId("m", 10),
      convId,
      authorId: ids[s.who],
      authorName: names[s.who],
      text: s.text,
      attachment: null,
      reactions: Object.fromEntries(
        (s.reactions ?? []).map(([emoji, whos]) => [emoji, whos.map((k) => ids[k])])
      ),
      parentId: parent?.id ?? null,
      replyCount: 0,
      editedAt: s.edited ? ts + 4 * MIN : null,
      deleted: false,
      ts,
    };
    if (parent) parent.replyCount += 1;
    out.push(m);
  }
  return out.sort((a, b) => a.ts - b.ts);
}

function makeConv(
  kind: Conversation["kind"],
  name: string,
  topic: string,
  memberKeys: PersonKey[],
  createdBy: PersonKey,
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

/* ─── Meetings ───────────────────────────────────────────── */

const CODE_ALPHABET = "abcdefghijkmnpqrstuvwxyz";
function meetCode(): string {
  const part = (n: number) =>
    Array.from({ length: n }, () => CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]).join("");
  return `${part(3)}-${part(4)}-${part(3)}`;
}

function makeEvent(
  title: string,
  by: PersonKey,
  participants: PersonKey[],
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
    createdAt: at(dayOffset - 3, 9),
  };
}

/* ─── Main ───────────────────────────────────────────────── */

async function main() {
  if (!config.DATABASE_URL) {
    console.error("DATABASE_URL is not set — start the local stack and check server/.env");
    process.exit(1);
  }
  const store = await createStore(config.DATABASE_URL);

  if (await store.getUserByEmail(`ali@${ORG}`)) {
    console.log(`Already seeded (ali@${ORG} exists) — nothing to do.`);
    await store.close();
    return;
  }

  /* Users */
  const passHash = hashPassword(PASSWORD);
  for (const p of PEOPLE) {
    await store.createUser({
      id: ids[p.key],
      email: p.email,
      name: p.name,
      passHash,
      createdAt: now - 30 * DAY,
      role: p.key === "ali" ? "superadmin" : "member",
      status: "active",
      statusText: "",
      title: "",
      avatarUrl: null,
      disabled: false,
    });
  }
  console.log(`✓ ${PEOPLE.length} users (@${ORG}, password: ${PASSWORD})`);

  /* Boards */
  const launch = makeBoard(
    "Product Launch",
    "ali",
    [["sara", "editor"], ["omar", "editor"], ["emma", "editor"], ["david", "viewer"]],
    [
      {
        title: "Backlog",
        cards: [
          { title: "Write launch-day blog post", by: "emma", assignees: ["emma"], labels: ["content"], priority: "medium", due: 6, age: 9 },
          { title: "Prepare App Store screenshots", by: "sara", assignees: ["sara"], labels: ["design"], color: "violet", due: 8, age: 8 },
          { title: "Localize onboarding to ES/DE", by: "ali", labels: ["i18n"], priority: "low", age: 12 },
          { title: "Plan referral program", by: "omar", desc: "Double-sided incentive, capped at 50 invites.", priority: "low", age: 6 },
        ],
      },
      {
        title: "In progress",
        wip: 4,
        cards: [
          {
            title: "Pricing page A/B test",
            by: "ali",
            assignees: ["ali", "omar"],
            labels: ["growth"],
            color: "amber",
            priority: "high",
            due: 2,
            age: 5,
            checklist: [["Draft variants", true], ["Set up experiment", true], ["Ship to 20%", false]],
            comments: [["omar", "Variant B is converting 12% better so far 👀", -1]],
          },
          {
            title: "Fix signup email deliverability",
            by: "david",
            assignees: ["ali"],
            labels: ["bug", "email"],
            color: "rose",
            priority: "urgent",
            due: -1,
            age: 4,
            locked: true,
            comments: [["david", "SPF record looks wrong for the new domain", -2], ["ali", "On it — rotating the DKIM keys today.", -1]],
          },
          {
            title: "Press kit for launch",
            by: "emma",
            assignees: ["emma", "sara"],
            labels: ["marketing"],
            color: "cyan",
            priority: "high",
            due: 3,
            age: 7,
            checklist: [["Logos & product shots", true], ["Founder bios", false], ["Fact sheet", false]],
          },
        ],
      },
      {
        title: "Review",
        wip: 3,
        cards: [
          {
            title: "New onboarding checklist flow",
            by: "sara",
            assignees: ["sara"],
            labels: ["design", "ux"],
            color: "violet",
            priority: "high",
            due: 1,
            age: 10,
            comments: [["ali", "Looks great — one nit on the empty state copy.", 0]],
          },
          { title: "Rate limiting for public API", by: "omar", assignees: ["omar"], labels: ["backend"], priority: "medium", due: 0, age: 6 },
        ],
      },
      {
        title: "Done",
        cards: [
          { title: "Migrate billing to usage-based plans", by: "ali", assignees: ["ali", "omar"], labels: ["backend", "billing"], color: "emerald", priority: "high", due: -3, age: 15 },
          { title: "Set up status page", by: "david", assignees: ["david"], labels: ["infra"], due: -5, age: 14 },
          { title: "Q2 retro writeup", by: "emma", labels: ["docs"], priority: "low", due: -7, age: 16 },
        ],
      },
    ],
    18
  );

  const redesign = makeBoard(
    "Website Redesign",
    "sara",
    [["ali", "editor"], ["emma", "editor"], ["zara", "editor"]],
    [
      {
        title: "To do",
        cards: [
          { title: "Dark-mode palette pass", by: "sara", assignees: ["zara"], labels: ["design"], color: "violet", priority: "medium", due: 4, age: 5 },
          { title: "Customer logos section", by: "emma", labels: ["content"], priority: "low", age: 4 },
          { title: "404 page illustration", by: "zara", labels: ["design"], color: "rose", priority: "low", age: 3 },
        ],
      },
      {
        title: "In progress",
        wip: 3,
        cards: [
          {
            title: "New landing hero + animation",
            by: "sara",
            assignees: ["sara", "zara"],
            labels: ["design", "frontend"],
            color: "cyan",
            priority: "urgent",
            due: 1,
            age: 6,
            checklist: [["Hero copy", true], ["Lottie animation", false], ["Responsive pass", false]],
            comments: [["emma", "Can we A/B the headline against the old one?", -1]],
          },
          { title: "Docs information architecture", by: "ali", assignees: ["ali"], labels: ["docs"], priority: "high", due: 2, age: 8 },
        ],
      },
      {
        title: "Done",
        cards: [
          { title: "Pick web font pairing", by: "zara", assignees: ["zara"], labels: ["design"], due: -4, age: 9 },
          { title: "Competitor teardown", by: "emma", labels: ["research"], due: -6, age: 11 },
        ],
      },
    ],
    12
  );

  const sprint = makeBoard(
    "Sprint 42",
    "omar",
    [["ali", "editor"], ["david", "editor"], ["fatima", "editor"], ["james", "editor"]],
    [
      {
        title: "Backlog",
        cards: [
          { title: "Flaky e2e: checkout spec", by: "james", labels: ["bug", "tests"], color: "rose", priority: "medium", age: 4 },
          { title: "Upgrade Node to 22 LTS", by: "david", labels: ["infra"], priority: "low", age: 5 },
          { title: "Spike: move image resize to worker", by: "fatima", labels: ["perf"], priority: "medium", age: 3 },
        ],
      },
      {
        title: "In progress",
        wip: 4,
        cards: [
          {
            title: "Webhook retries with backoff",
            by: "omar",
            assignees: ["omar", "fatima"],
            labels: ["backend"],
            color: "amber",
            priority: "high",
            due: 1,
            age: 4,
            checklist: [["Retry queue", true], ["Dead-letter handling", false], ["Alerting", false]],
          },
          { title: "Search: typo tolerance", by: "ali", assignees: ["ali"], labels: ["search"], priority: "medium", due: 3, age: 5 },
          {
            title: "Memory leak in socket layer",
            by: "david",
            assignees: ["david"],
            labels: ["bug", "perf"],
            color: "rose",
            priority: "urgent",
            due: 0,
            age: 2,
            locked: true,
            comments: [["omar", "Heap snapshots point at the presence map — listeners never detach.", 0]],
          },
        ],
      },
      {
        title: "Review",
        cards: [
          { title: "Audit log export (CSV)", by: "fatima", assignees: ["fatima"], labels: ["feature"], priority: "medium", due: 1, age: 6 },
        ],
      },
      {
        title: "Done",
        cards: [
          { title: "Rotate production secrets", by: "omar", assignees: ["omar"], labels: ["security"], color: "emerald", priority: "urgent", due: -2, age: 7 },
          { title: "Slow query on /api/me/tasks", by: "ali", assignees: ["ali"], labels: ["perf"], due: -3, age: 8 },
          { title: "Bump Postgres to 16", by: "david", labels: ["infra"], due: -8, age: 12 },
        ],
      },
    ],
    9
  );

  const marketing = makeBoard(
    "Marketing Q3",
    "emma",
    [["ali", "viewer"], ["sara", "viewer"], ["james", "editor"]],
    [
      {
        title: "Ideas",
        cards: [
          { title: "Founder podcast tour", by: "emma", labels: ["brand"], priority: "low", age: 6 },
          { title: "Comparison landing pages", by: "james", labels: ["seo"], priority: "medium", age: 5 },
        ],
      },
      {
        title: "In progress",
        cards: [
          { title: "July newsletter", by: "emma", assignees: ["emma"], labels: ["email"], color: "cyan", priority: "high", due: 2, age: 4, checklist: [["Draft", true], ["Design review", false]] },
          { title: "Case study: Northwind", by: "james", assignees: ["james"], labels: ["content"], priority: "medium", due: 5, age: 7 },
        ],
      },
      {
        title: "Shipped",
        cards: [
          { title: "G2 review campaign", by: "emma", labels: ["growth"], due: -10, age: 20 },
          { title: "Launch teaser video", by: "james", labels: ["video"], color: "violet", due: -2, age: 9 },
        ],
      },
    ],
    22
  );

  for (const b of [launch, redesign, sprint, marketing]) await store.saveBoard(b.id, b);
  console.log(`✓ 4 boards, ${
    [launch, redesign, sprint, marketing].reduce((a, b) => a + Object.keys(b.cards).length, 0)
  } cards (overdue, due today, and upcoming)`);

  /* Channels, groups, DMs */
  const general = makeConv("channel", "general", "Company-wide announcements & chatter", ["ali", "sara", "omar", "emma", "david", "fatima", "james", "zara"], "ali", 25);
  const engineering = makeConv("channel", "engineering", "Ship it 🚀", ["ali", "omar", "david", "fatima", "james"], "omar", 20);
  const design = makeConv("channel", "design", "Crit, tokens, and pixels", ["sara", "zara", "emma", "ali"], "sara", 18);
  const random = makeConv("channel", "random", "Everything off-topic", ["ali", "sara", "omar", "emma", "david", "fatima", "james", "zara"], "emma", 25);
  const warRoom = makeConv("group", "Launch war-room", "", ["ali", "sara", "omar", "emma"], "ali", 6);
  const dmSara = makeConv("dm", "", "", ["ali", "sara"], "ali", 15);
  const dmOmar = makeConv("dm", "", "", ["ali", "omar"], "omar", 12);
  const dmEmma = makeConv("dm", "", "", ["ali", "emma"], "emma", 8);
  const dmDavid = makeConv("dm", "", "", ["ali", "david"], "ali", 5);

  const generalMsgs = buildMessages(general.id, [
    { who: "ali", text: "Welcome everyone to LiveBoard! This is our new home for boards, chat and meetings.", t: [-9, 9, 5] },
    { who: "emma", text: "Loving it already 🎉", t: [-9, 9, 12], reactions: [["🎉", ["sara", "omar", "david"]]] },
    { who: "omar", text: "Reminder: sprint planning moved to *Tuesday 11:00* this week.", t: [-7, 10, 30] },
    { who: "sara", text: "New brand colors are live in Figma — thoughts welcome in #design.", t: [-6, 14, 2] },
    { who: "david", text: "Deployed the status page: https://status.acme.dev", t: [-5, 16, 40], reactions: [["🚀", ["ali", "omar"]]] },
    { who: "fatima", text: "Postgres 16 upgrade is done. ~18% faster on the heavy dashboards.", t: [-4, 11, 15], reactions: [["🔥", ["ali", "david", "james"]]] },
    { who: "ali", text: "Quarterly all-hands next week — agenda in the calendar. Bring questions!", t: [-3, 9, 45] },
    { who: "james", text: "Case study draft is out for review, feedback by Friday please 🙏", t: [-2, 15, 20] },
    { who: "emma", text: "Launch teaser video just crossed 10k views 📈", t: [-1, 12, 5], reactions: [["📈", ["ali", "sara", "omar", "zara"]], ["🎉", ["david"]]] },
    { who: "sara", text: "Design review at 2 today — join if you care about the new hero.", t: [0, 8, 50] },
    { who: "omar", text: "@Ali Raza can you look at the webhook retries PR before standup?", t: [0, 9, 10] },
    { who: "david", text: "Heads up: brief API blip at 9:40 while I rotate certs.", t: [0, 9, 25] },
  ]);
  // Thread on the sprint-planning message
  generalMsgs.push(...buildMessages(general.id, [
    { who: "fatima", text: "Does that include the retro or just planning?", t: [-7, 10, 45] },
  ]).map((m) => ({ ...m, parentId: generalMsgs[2]!.id })));
  generalMsgs[2]!.replyCount = 1;

  const engineeringMsgs = buildMessages(engineering.id, [
    { who: "omar", text: "Sprint 42 board is up — grab your tickets.", t: [-8, 9, 30] },
    { who: "david", text: "Found the memory leak 🎯 presence listeners never detach on disconnect.", t: [-2, 17, 10], reactions: [["🎯", ["omar", "ali", "fatima"]]] },
    { who: "ali", text: "Typo tolerance for search is behind a flag — `search_fuzzy`. Try it and report weirdness.", t: [-1, 13, 25] },
    { who: "fatima", text: "Audit log export in review. It streams, so big orgs won't OOM us.", t: [-1, 16, 55] },
    { who: "james", text: "```\nFAIL e2e/checkout.spec.ts (3 retries)\n```\nanyone else seeing this locally?", t: [0, 10, 5] },
    { who: "omar", text: "@Ali Raza webhook retries PR is green now, needs your 👍", t: [0, 11, 30] },
  ]);

  const designMsgs = buildMessages(design.id, [
    { who: "sara", text: "Crit at 2pm — bring the onboarding flows.", t: [-4, 10, 0] },
    { who: "zara", text: "Font pairing shortlist: Inter + Fraunces, or Inter + Newsreader. Votes?", t: [-3, 15, 30], reactions: [["1️⃣", ["sara", "emma"]], ["2️⃣", ["ali"]]] },
    { who: "emma", text: "Hero copy v3 is in the doc — much punchier.", t: [-1, 11, 45] },
    { who: "sara", text: "Dark mode palette merged 🌙 check the new tokens page.", t: [0, 9, 40], reactions: [["🌙", ["zara", "ali"]]] },
  ]);

  const randomMsgs = buildMessages(random.id, [
    { who: "james", text: "Office coffee machine achieves sentience, refuses decaf orders.", t: [-6, 12, 30], reactions: [["😂", ["emma", "david", "zara", "ali"]]] },
    { who: "zara", text: "Friday playlist, drop your songs 🎧", t: [-1, 17, 20] },
    { who: "emma", text: "Team lunch next Thursday — vote: 🍕 or 🌮", t: [0, 12, 15], reactions: [["🍕", ["ali", "james", "david"]], ["🌮", ["sara", "omar", "zara"]]] },
  ]);

  const warRoomMsgs = buildMessages(warRoom.id, [
    { who: "ali", text: "T-minus 10 days. This is the launch coordination room — keep it high-signal.", t: [-5, 9, 0] },
    { who: "emma", text: "Press kit 60% done. Founder bios still missing (looking at you @Ali Raza).", t: [-3, 14, 20] },
    { who: "sara", text: "Onboarding flow is in review — last blocking design task.", t: [-1, 10, 35] },
    { who: "omar", text: "Deliverability fix is deployed, signup emails landing in inbox again ✅", t: [0, 8, 45], reactions: [["✅", ["ali", "emma"]]] },
    { who: "emma", text: "Launch-day run of show drafted, will walk through it at the product sync.", t: [0, 12, 40] },
  ]);

  const dmSaraMsgs = buildMessages(dmSara.id, [
    { who: "sara", text: "Got 20 min today to look at the onboarding empty states?", t: [-1, 15, 10] },
    { who: "ali", text: "Sure — after standup tomorrow?", t: [-1, 15, 25] },
    { who: "sara", text: "Perfect. I'll bring the Figma.", t: [-1, 15, 26], reactions: [["👍", ["ali"]]] },
    { who: "sara", text: "Also pushed the dark palette, curious what you think.", t: [0, 9, 55] },
    { who: "sara", text: "One more thing — can we get the new hero on staging today?", t: [0, 13, 5] },
  ]);

  const dmOmarMsgs = buildMessages(dmOmar.id, [
    { who: "omar", text: "The deliverability card is locked to you — DKIM keys are in the vault.", t: [-2, 11, 0] },
    { who: "ali", text: "Rotated and verified. Test emails all green now.", t: [-1, 9, 30], reactions: [["🙌", ["omar"]]] },
    { who: "omar", text: "Legend. Closing the incident.", t: [-1, 9, 35] },
  ]);

  const dmEmmaMsgs = buildMessages(dmEmma.id, [
    { who: "emma", text: "Your founder bio — 3 sentences, due yesterday 😄", t: [-2, 16, 0] },
    { who: "ali", text: "Fair. Sending tonight, promise.", t: [-2, 16, 8] },
    { who: "emma", text: "Holding you to it. Also the podcast tour idea — worth 15 min at the sync?", t: [0, 11, 50] },
  ]);

  const dmDavidMsgs = buildMessages(dmDavid.id, [
    { who: "ali", text: "Nice find on the socket leak. What was the fix?", t: [0, 10, 20] },
    { who: "david", text: "Detach presence listeners in the disconnect handler — one-liner, embarrassing 😅", t: [0, 10, 32] },
  ]);

  const convData: [Conversation, DirectMessage[]][] = [
    [general, generalMsgs],
    [engineering, engineeringMsgs],
    [design, designMsgs],
    [random, randomMsgs],
    [warRoom, warRoomMsgs],
    [dmSara, dmSaraMsgs],
    [dmOmar, dmOmarMsgs],
    [dmEmma, dmEmmaMsgs],
    [dmDavid, dmDavidMsgs],
  ];
  let msgCount = 0;
  for (const [conv, msgs] of convData) {
    const last = msgs.filter((m) => !m.parentId).at(-1) ?? msgs.at(-1)!;
    conv.lastTs = last.ts;
    conv.lastPreview = `${last.authorName}: ${last.text.slice(0, 80)}`;
    await store.saveConversation(conv);
    await store.saveMessages(conv.id, msgs);
    msgCount += msgs.length;
  }
  console.log(`✓ 4 channels, 1 group, 4 DMs — ${msgCount} messages with threads & reactions`);

  /* Read state: Ali has read most things, with believable unread pockets. */
  const aliReads: Record<string, number> = {};
  for (const [conv, msgs] of convData) {
    const tops = msgs.filter((m) => !m.parentId);
    if (conv.id === general.id) aliReads[conv.id] = tops.at(-3)!.ts; // 2 unread
    else if (conv.id === dmSara.id) aliReads[conv.id] = tops.at(-3)!.ts; // 2 unread
    else if (conv.id === warRoom.id) aliReads[conv.id] = tops.at(-2)!.ts; // 1 unread
    else if (conv.id === engineering.id) aliReads[conv.id] = tops.at(-2)!.ts; // 1 unread
    else aliReads[conv.id] = conv.lastTs;
  }
  await store.saveReads(ids.ali, aliReads);
  // Everyone else has read everything (keeps their state clean if you log in as them).
  for (const p of PEOPLE) {
    if (p.key === "ali") continue;
    const reads: Record<string, number> = {};
    for (const [conv] of convData)
      if (conv.memberIds.includes(ids[p.key])) reads[conv.id] = conv.lastTs;
    await store.saveReads(ids[p.key], reads);
  }

  /* Events: last week, today, and the days ahead */
  const events: OrgEvent[] = [
    // Past
    makeEvent("Daily standup", "omar", ["ali", "david", "fatima", "james"], -4, 9, 30, 15),
    makeEvent("Daily standup", "omar", ["ali", "david", "fatima", "james"], -3, 9, 30, 15),
    makeEvent("Design crit", "sara", ["zara", "emma", "ali"], -4, 14, 0, 45),
    makeEvent("Incident review: signup emails", "david", ["ali", "omar"], -2, 16, 0, 30),
    makeEvent("Daily standup", "omar", ["ali", "david", "fatima", "james"], -1, 9, 30, 15),
    // Today
    makeEvent("Daily standup", "omar", ["ali", "david", "fatima", "james"], 0, 9, 30, 15),
    makeEvent("Product sync", "ali", ["sara", "omar", "emma"], 0, new Date(now + 2 * HOUR).getHours(), 0, 30),
    makeEvent("Design review: landing hero", "sara", ["ali", "zara", "emma"], 0, 14, 0, 45),
    // Future
    makeEvent("Sprint 43 planning", "omar", ["ali", "david", "fatima", "james"], 1, 11, 0, 60),
    makeEvent("1:1 Ali / Sara", "ali", ["sara"], 2, 10, 30, 30),
    makeEvent("Client demo: Northwind", "emma", ["ali", "james"], 2, 15, 0, 45),
    makeEvent("Launch go/no-go", "ali", ["sara", "omar", "emma", "david"], 4, 13, 0, 60),
    makeEvent("Quarterly all-hands", "ali", ["sara", "omar", "emma", "david", "fatima", "james", "zara"], 6, 16, 0, 60),
    makeEvent("Sprint 42 retro", "omar", ["ali", "david", "fatima", "james"], 8, 15, 0, 45),
  ];
  for (const e of events) await store.saveEvent(e);
  console.log(`✓ ${events.length} calendar events (past, today, upcoming) with meeting rooms`);

  /* Notifications for Ali: some unread, some read */
  const aliNotifications: AppNotification[] = [
    {
      id: newId("n"), type: "chat.mention", read: false, ts: at(0, 11, 30),
      title: "Omar Farooq mentioned you in #engineering",
      body: "webhook retries PR is green now, needs your 👍",
      link: `/messages?c=${engineering.id}`,
    },
    {
      id: newId("n"), type: "event.invite", read: false, ts: at(0, 8, 0),
      title: `Sara Khan invited you to "Design review: landing hero"`,
      body: "Today · 45 min",
      link: "/calendar",
    },
    {
      id: newId("n"), type: "chat.reaction", read: false, ts: at(-1, 9, 36),
      title: "Omar Farooq reacted 🙌 to your message",
      body: "Rotated and verified. Test emails all green now.",
      link: `/messages?c=${dmOmar.id}`,
    },
    {
      id: newId("n"), type: "chat.message", read: true, ts: at(-1, 15, 10),
      title: "Sara Khan sent you a message",
      body: "Got 20 min today to look at the onboarding empty states?",
      link: `/messages?c=${dmSara.id}`,
    },
    {
      id: newId("n"), type: "board.invite", read: true, ts: at(-8, 10, 0),
      title: `Omar Farooq added you to "Sprint 42"`,
      body: "as editor",
      link: `/board/${sprint.id}`,
    },
  ];
  aliNotifications.sort((a, b) => b.ts - a.ts);
  await store.saveNotifications(ids.ali, aliNotifications);
  console.log("✓ notifications for Ali (3 unread)");

  await store.close();
  console.log("\nSeed complete. Sign in with:");
  for (const p of PEOPLE) console.log(`  ${p.email.padEnd(20)} ${PASSWORD}${p.key === "ali" ? "   <- main demo account" : ""}`);
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
