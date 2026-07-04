/**
 * Chat-volume seeder — floods the ali@acme.dev ↔ sara@acme.dev DM with
 * hundreds of realistic work messages spread over the past ~5 weeks, including
 * reactions, edits and thread replies. Built to exercise history pagination.
 *
 * Run:  npm run seed:chat -w liveboard-server
 * Safe: requires seed.ts to have run; skips if the DM already looks flooded.
 */
import { config } from "./config.js";
import { createStore } from "./store.js";
import { newId } from "./ids.js";
import type { Conversation, DirectMessage } from "@liveboard/shared";

const ORG = "acme.dev";
const DAY = 86_400_000;
const TARGET = 320; // top-level messages to generate

const rand = (n: number) => Math.floor(Math.random() * n);
const pick = <T>(arr: readonly T[]): T => arr[rand(arr.length)]!;
const chance = (p: number) => Math.random() < p;

/* ─── Dialogue pools (Ali = eng lead, Sara = design) ─────── */

const OPENERS_ALI = [
  "Morning! Did you get a chance to look at the board redesign PR?",
  "Quick one — are the empty-state illustrations final or still WIP?",
  "The insights panel numbers look off on staging, can you sanity-check the mock?",
  "Can we sync 15 min about the onboarding flow before standup?",
  "Sara, the new card modal is live on staging. Feedback welcome.",
  "Do you have the Figma link for the calendar week view handy?",
  "Heads up: we're moving the launch review to Thursday.",
  "The mobile bottom nav is in — matches your spec except the badge position.",
  "What do you think about collapsing the sidebar sections by default?",
  "Customer feedback in: three orgs asked for a denser board layout.",
  "I pushed the dark-mode contrast fixes you flagged.",
  "Can you review the inbox grouping copy when you get a sec?",
  "We need a decision on the WIP-limit warning color today.",
  "The skeleton loaders are in — do they match what you had in mind?",
  "Zara's onboarding carousel needs your sign-off before it ships.",
] as const;

const OPENERS_SARA = [
  "Hey! The spacing on the card checklists still looks cramped to me.",
  "Ali, who owns the notification toast styling now?",
  "New palette proposal is in Figma — tokens page updated.",
  "Can eng squeeze in the avatar-border tweak this sprint?",
  "The meeting lobby screen tests really well with users btw.",
  "I keep hitting a flash of unstyled text on the overview page.",
  "Thoughts on moving the search bar into the header?",
  "User testing notes from Friday are in the doc — 4 solid insights.",
  "The activity feed timestamps wrap weirdly on 13-inch screens.",
  "Design review moved to 14:00, calendar updated.",
  "Can we kill the confirmation dialog on column delete? It's double-friction.",
  "The channel browser modal needs a max height — it grows forever.",
  "I mocked a compact density mode like customers asked. Link incoming.",
  "Pleasant surprise — the drag animation feels really smooth now 🙌",
  "Where did we land on the profile-card hover delay?",
] as const;

const FOLLOWUPS = [
  "Looking now, give me 10 minutes.",
  "Yes — I'll push a fix before lunch.",
  "Hmm, that's on staging only I think. Checking.",
  "Good catch, filing it on the board.",
  "Agreed, let's do it that way.",
  "Can you drop a screenshot here?",
  "Sure — here's the link, second page.",
  "That's from the old token set, I'll swap it.",
  "Works for me. Anything else blocking?",
  "Let me profile it first, might be the socket reconnect.",
  "I'd rather keep it consistent with the mockups for now.",
  "Deal. Adding it to the sprint.",
  "It's intentional actually — Slack does the same thing.",
  "Ship it 🚀",
  "Not convinced — can we A/B it after launch?",
  "The tests are green, merging now.",
  "One sec, in a meeting until the hour.",
  "Done ✅ deployed to staging.",
  "I measured it: 180ms faster on cold load.",
  "Let's grab 10 minutes after standup tomorrow.",
] as const;

const CLOSERS = [
  "Perfect, thanks!",
  "Great, closing the loop here.",
  "Thanks — that unblocks me.",
  "Awesome. Have a good one!",
  "👍",
  "Merged. On to the next one.",
  "Cool, talk tomorrow.",
  "Noted, see you at the review.",
] as const;

const THREAD_REPLIES = [
  "Following up here so the channel stays clean — repro steps attached.",
  "Same on my machine, Chrome 126.",
  "Fixed in the latest commit, can you re-verify?",
  "Verified ✅",
  "Still seeing it on Safari though.",
  "Moving this to the board so it doesn't get lost.",
] as const;

const EMOJIS = ["👍", "🔥", "🎉", "❤️", "😂", "👀", "🚀", "💯"] as const;

/* ─── Main ───────────────────────────────────────────────── */

async function main() {
  if (!config.DATABASE_URL) {
    console.error("DATABASE_URL is not set — start the local stack and check server/.env");
    process.exit(1);
  }
  const store = await createStore(config.DATABASE_URL);

  const ali = await store.getUserByEmail(`ali@${ORG}`);
  const sara = await store.getUserByEmail(`sara@${ORG}`);
  if (!ali || !sara) {
    console.error(`Missing ali@${ORG} or sara@${ORG} — run "npm run seed -w liveboard-server" first.`);
    await store.close();
    process.exit(1);
  }

  /* Find (or create) their DM */
  const aliConvs = await store.listConversationsForUser(ali.id);
  let dm = aliConvs.find(
    (c) => c.kind === "dm" && c.memberIds.includes(sara.id) && c.memberIds.length === 2
  );
  if (!dm) {
    dm = {
      id: newId("cv", 12),
      kind: "dm",
      name: "",
      topic: "",
      org: ORG,
      memberIds: [ali.id, sara.id],
      memberNames: { [ali.id]: ali.name, [sara.id]: sara.name },
      createdBy: ali.id,
      createdAt: Date.now() - 40 * DAY,
      lastTs: 0,
      lastPreview: "",
    } satisfies Conversation;
    console.log("No existing DM found — creating one.");
  }

  const existing = await store.getMessages(dm.id);
  if (existing.length > 250) {
    console.log(`DM already has ${existing.length} messages — nothing to do.`);
    await store.close();
    return;
  }

  /* Generate scenes of alternating messages across the past ~35 days.
     Timestamps stay strictly increasing and end shortly before now. */
  const people = [
    { id: ali.id, name: ali.name },
    { id: sara.id, name: sara.name },
  ] as const;

  const startTs = Date.now() - 35 * DAY;
  const endTs = Date.now() - 10 * 60_000;
  const fresh: DirectMessage[] = [];
  let ts = startTs;
  let topLevelCount = 0;

  const makeMsg = (author: (typeof people)[number], text: string, parentId: string | null = null): DirectMessage => ({
    id: newId("m", 10),
    convId: dm!.id,
    authorId: author.id,
    authorName: author.name,
    text,
    attachment: null,
    reactions: {},
    parentId,
    replyCount: 0,
    editedAt: null,
    deleted: false,
    ts,
  });

  while (topLevelCount < TARGET && ts < endTs) {
    // A scene: opener + 2–6 alternating follow-ups + sometimes a closer.
    let turn = rand(2); // 0 = Ali opens, 1 = Sara opens
    const opener = makeMsg(people[turn]!, turn === 0 ? pick(OPENERS_ALI) : pick(OPENERS_SARA));
    fresh.push(opener);
    topLevelCount++;

    const followups = 2 + rand(5);
    for (let i = 0; i < followups && topLevelCount < TARGET; i++) {
      // replies come quickly: 30s – 12min apart
      ts += 30_000 + rand(12 * 60_000);
      turn = 1 - turn;
      const m = makeMsg(people[turn]!, pick(FOLLOWUPS));
      if (chance(0.18)) m.reactions[pick(EMOJIS)] = [people[1 - turn]!.id];
      if (chance(0.06)) m.editedAt = m.ts + 60_000 + rand(10 * 60_000);
      fresh.push(m);
      topLevelCount++;
    }
    if (chance(0.6) && topLevelCount < TARGET) {
      ts += 60_000 + rand(20 * 60_000);
      turn = 1 - turn;
      const closer = makeMsg(people[turn]!, pick(CLOSERS));
      if (chance(0.25)) closer.reactions[pick(EMOJIS)] = [people[1 - turn]!.id];
      fresh.push(closer);
      topLevelCount++;
    }

    // Occasionally the opener grows a small thread.
    if (chance(0.12)) {
      const replies = 1 + rand(3);
      for (let i = 0; i < replies; i++) {
        ts += 2 * 60_000 + rand(30 * 60_000);
        const author = people[rand(2)]!;
        fresh.push(makeMsg(author, pick(THREAD_REPLIES), opener.id));
        opener.replyCount++;
      }
    }

    // Gap to the next scene: 1.5h – 14h, skewed to land in work hours.
    ts += 90 * 60_000 + rand(12.5 * 60 * 60_000);
    const hour = new Date(ts).getHours();
    if (hour < 8) ts += (8 - hour) * 60 * 60_000; // skip the night
  }

  /* Merge with whatever was already there, keep chronological order. */
  const all = [...existing, ...fresh].sort((a, b) => a.ts - b.ts);
  await store.saveMessages(dm.id, all);

  const lastTop = [...all].reverse().find((m) => !m.parentId)!;
  dm.lastTs = lastTop.ts;
  dm.lastPreview = `${lastTop.authorName}: ${lastTop.text.slice(0, 80)}`;
  await store.saveConversation(dm);

  /* Both have read everything — this seeder is about volume, not badges. */
  for (const u of [ali, sara]) {
    const reads = await store.getReads(u.id);
    reads[dm.id] = dm.lastTs;
    await store.saveReads(u.id, reads);
  }

  const threads = fresh.filter((m) => m.parentId).length;
  console.log(
    `✓ ${fresh.length} messages added to the ${ali.name} ↔ ${sara.name} DM ` +
      `(${fresh.length - threads} top-level, ${threads} thread replies; ` +
      `${all.length} total, spanning ~35 days)`
  );

  await store.close();
}

main().catch((err) => {
  console.error("Chat seed failed:", err);
  process.exit(1);
});
