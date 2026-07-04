# Synq — one workspace for everything your team does

**Chat like Slack. Meet like Google Meet. Plan like Jira. All in one place — Synq.**

Synq brings your team's conversations, video meetings, task boards, calendar and
notifications together in a single, fast, real-time workspace. No more paying
for four tools, switching between five tabs, or losing decisions in the gaps
between apps.

**Live demo:** [liveboard-web.vercel.app](https://liveboard-web.vercel.app) ·
Sign in with `ali@acme.dev` / `password123` to explore a fully populated workspace.

---

## Why teams choose Synq

**Everything in one place.** A message becomes a task with `/task`. A chat
becomes a meeting with `/meet`. A due date becomes a reminder on your calendar
and a notification in your inbox. Work flows between conversation, decision and
execution without ever leaving Synq.

**Truly real-time.** Every board, chat and dashboard updates live for everyone,
instantly. Two people can drag the same card, type in the same thread or join
the same call — Synq keeps everyone in sync, always.

**One org, zero setup.** Everyone with your company email domain automatically
lands in the same workspace. Invite by link, assign a role, done.

**Free to run.** The entire platform deploys on free-tier cloud services —
perfect for startups, student teams and side projects.

---

## What's inside

### 💬 Messaging — a full Slack-style hub
Channels, group chats and direct messages, organized in a familiar sidebar.
Threads keep discussions tidy; @mentions, emoji reactions, message editing,
file and image sharing, typing indicators, unread badges and full message
search make sure nothing slips. Presence dots show who's online, away — or
busy in a meeting.

### 🎥 Meetings — video calls without the third-party license
Start an instant meeting or schedule one for later, right from any chat with
`/meet`, or from the dedicated Meet home. A Google Meet-style experience: a
lobby to check your camera and microphone before joining, screen sharing,
speaker/grid layouts, and busy indicators so teammates know you're on a call.
Calls run peer-to-peer for privacy and low latency.

### 📋 Task boards — visual project management
Kanban boards with columns, WIP limits, priorities, labels, due dates,
checklists, comments and file-rich cards. Assign tasks to teammates, lock
sensitive cards to their owners, filter by assignee, and undo any mistake —
even across users. Templates (sprint, retro, kanban) get a new project moving
in seconds.

### 📅 Calendar & reminders
A week view of your meetings, task deadlines and personal reminders. Click any
slot to add a task or reminder; click any event for its details. When the time
comes, Synq notifies you — in-app toast, inbox entry, sound and desktop
notification.

### 🏠 Today dashboard
Sign in and see exactly what your day looks like: the next meeting with a
one-click join button, tasks due, threads that need your reply, and a universal
search across boards, tasks, people and conversations.

### 📊 Insights & analytics
Per-board insights (workload per member, overdue items, priority breakdown)
and an organization-wide overview page for spotting bottlenecks before they
become problems.

### 🔐 Roles, admin & security
Role-based access on every board (owner / editor / viewer) enforced on every
single action. Organization superadmins get a dedicated admin console for user
management. Accounts are protected with industry-standard password hashing and
token-based sessions; every request is validated server-side.

---

## Who it's for

| Team | How Synq helps |
| ---- | -------------- |
| **Startups** | Replace 3–4 SaaS subscriptions with one free, self-hosted workspace |
| **Product & engineering teams** | Sprint boards, standup meetings and incident channels in one tool |
| **Agencies** | A separate board per client, chat per project, meetings with anyone via a link |
| **Student & OSS teams** | Free hosting, zero-friction onboarding by email domain |

---

## See it in action

1. Open the [live demo](https://liveboard-web.vercel.app) and sign in as
   `ali@acme.dev` / `password123` (organization superadmin).
2. Check the **Today dashboard**, then open **Messages** — try `/meet` in any
   conversation to start a video meeting.
3. Open a **board** in two browser windows and drag the same card — watch both
   stay in sync.
4. Visit the **Calendar**, click a slot, and set a reminder a minute from now.

More demo accounts: `sara@acme.dev`, `omar@acme.dev`, `emma@acme.dev` … (all
`password123`).

---

## For developers & operators

- **[DEV.md](./DEV.md)** — architecture, local setup, seeding demo data,
  scripts, testing and the contribution workflow.
- **[DEPLOY.md](./DEPLOY.md)** — step-by-step free-tier deployment
  (Vercel + Koyeb/Render + Neon).

Synq is a TypeScript monorepo: Next.js 15 + React 19 on the front,
Node/Express + Socket.io on the back, PostgreSQL for persistence, Redis for
scale-out, WebRTC for calls.
