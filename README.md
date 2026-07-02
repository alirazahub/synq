# LiveBoard — real-time collaborative kanban

Multiplayer kanban with **accounts, role-based sharing, invites, in-app chat, live cursors, presence, instant sync, undo/redo and a full activity trail** across every connected client. Open a board in two tabs and watch them mirror each other.

**Live demo:** _add your link_ · **Stack:** TypeScript · Next.js 15 · React 19 · Socket.io · Node/Express · Zod · JWT · Redis · PostgreSQL · Vitest · Docker

## Features

**App shell & flow**

- Marketing landing page for visitors (feature grid, how-it-works, live demo CTA) — signing in swaps it for a **Today dashboard**: date header with a live "N boards · N tasks due · N threads waiting" summary, an *Up next* hero card (your most urgent assigned task), my-tasks-due list, needs-your-reply threads, boards with role badges and template-picker board creation
- **Icon side rail** navigation (Home / Inbox / Messages) with a live unread dot and an account menu (identity, org badge, quick links, sign out) — consistent across signed-in pages
- **Search everything** — one search box over your boards, assigned tasks, conversations and org people, with grouped, navigable results
- **Inbox** (`/inbox`) — notifications split into *Needs you* (invites, group adds, calls — with Review/Open/Join actions) and *FYI*, plus one-click clear
- `GET /api/me/tasks` aggregates your assigned cards across every board (due-date first, then priority) to power the dashboard
- Auth page with a split pitch/form layout, `?mode=register` deep link, live "you'll join @domain" hint, and an already-signed-in redirect
- Signing out drops the personal notification socket and returns you to the landing page

**Accounts & sharing**

- Email/password accounts — scrypt-hashed passwords, JWT sessions, login rate limiting
- Role-based authorization per board: **owner / editor / viewer**, enforced on every socket event
- Invite links (role baked into the token) and direct invites by email
- Link access setting: members only, anyone-with-link can view, or edit — guests welcome on link-shared boards
- Live enforcement: promoting someone applies instantly; removed members are kicked from open sessions in real time
- Undo can never time-travel security: membership and sharing settings are excluded from history restores

**Organizations & messaging**

- Organizations by email domain — everyone `@gmail.com` (or `@acme.io`, …) forms one org automatically
- People directory (`/messages`) listing everyone in your org, with one-click DMs
- Direct messages and named group chats, org-scoped and delivered in real time to every open tab
- File & image sharing (up to 8 MB): images preview inline, other files download as chips; only server-issued upload URLs are accepted
- Emoji picker in the composer and Slack-style emoji reactions on any message (toggle, live-synced, hover to see who reacted)
- Clickable links in messages (XSS-safe rendering)
- **Video/audio calls** in any DM or group chat — WebRTC mesh (up to 8 people): media flows peer-to-peer, the server only relays signaling; mic/cam toggles, live "call in progress" badges, and a call notification to every member
- Real-time in-app notifications (🔔 bell on every page): board invites, group-chat adds, and messages received while offline — pushed live over the personal socket room and persisted (last 50)
- Direct email board invites are restricted to your organization; invite links still work for anyone

**Collaboration**

- In-app chat per board (persisted, capped at 200 messages, unread badge, typing indicators)
- Live cursors with name tags (volatile packets, ~30fps throttle)
- Card-focus presence — see who has a card open, on the card and inside it
- Presence avatars and online count per board
- Instant sync of every mutation to all connected clients
- Optimistic drag & drop — moves apply locally before the server round-trip; the authoritative echo confirms or corrects
- Automatic state resync on reconnect

**Kanban**

- Multiple boards with shareable URLs (`/board/<id>`) — create, join by ID, my-boards + recent-boards lists
- Board templates: kanban, sprint, retro, blank
- Cards: title, description, color, priority, due dates, labels, comments, checklists with progress bars
- **Task assignment** — assign board members to cards (avatar stacks on cards); the owner assigns anyone, editors claim/release tasks themselves; removing a member auto-strips their assignments
- **Card locking** — lock a card to its assignees: only they (or the owner) can edit, move, or delete it, enforced server-side; comments stay open for discussion; undo/redo can never bypass a lock
- Assignee filter — "My tasks", unassigned, or per member; workload chart (cards + overdue per member) in Insights
- Precise drag & drop — drop a card at an exact position, with a live drop indicator
- Columns: create, rename (double-click), reorder, delete, soft WIP limits (over-limit warns in red)
- Command palette (`Ctrl+K`) — fuzzy card search + quick actions
- Insights panel — cards per column, priority breakdown, workload per member, overdue/due-soon, checklist progress, activity rate
- Board rename, search + priority filtering, JSON export

**Engineering**

- **Shared TypeScript contracts** — one `@liveboard/shared` package types both socket ends; Zod validates every client payload on the server
- **Server-authoritative state with undo/redo** — snapshot ring buffer per board; an undo is just the next authoritative broadcast, so it is race-free by construction
- **Rate limiting** — token buckets per socket (separate budgets for mutations and cursor packets)
- **Activity log** — capped, newest-first, streamed live to an activity feed
- **Observability** — structured logging, `/health` and `/metrics` endpoints
- **Unit-tested domain core** — board operations are pure functions covered by Vitest
- Light/dark theme, keyboard shortcuts (`Ctrl+Z`, `Ctrl+Shift+Z`, `/` to search), graceful shutdown, Dockerized

## Architecture

```
 Browser (Next.js on Vercel)
    │  WebSocket (typed Socket.io events, shared TS contracts)
    ▼
 Socket.io server (Node/Express, Railway/Fly)
    ├── JWT auth (socket handshake + REST bearer), role checks on every event
    ├── Zod validation + token-bucket rate limiting per socket
    ├── Board ops engine (pure, unit-tested) + undo/redo snapshots
    ├── Redis pub/sub adapter   → horizontal scaling across instances
    └── PostgreSQL (JSONB)      → boards, users, invites, chats; debounced writes
```

Design decisions worth reading in the code:

- **Authoritative server state.** Every mutation rebroadcasts the full board, so two users dragging the same card resolve deterministically — no client-side merge bugs. Undo/redo builds on the same principle: restoring a snapshot is just another authoritative broadcast.
- **Graceful degradation.** No `DATABASE_URL`? In-memory store. No `REDIS_URL`? Single-instance mode. The app runs in one command and upgrades to production infra via env vars only.
- **Debounced persistence.** Rapid drag events coalesce into one Postgres write per 400ms per board.
- **Volatile cursor packets.** Cursor moves use `socket.volatile` (drop-if-congested), client-side throttling at ~30fps, and their own rate-limit bucket — presence never contends with data.
- **Validation at the boundary.** Every socket event is parsed with Zod before it touches domain logic; invalid or over-limit traffic is counted in `/metrics`.

## Project layout

```
liveboard/            npm workspaces monorepo
├── shared/           @liveboard/shared — domain types + Zod schemas + socket event maps
├── server/           Socket.io server: board ops, history, rate limits, REST API, tests
├── web/              Next.js app: home + board pages, components, hooks
├── docker-compose.yml   Postgres + Redis + server, one command
└── .github/workflows/   CI: typecheck, tests, web build, Docker build
```

## Run locally (zero setup)

```bash
npm install
npm run dev        # server on :4000 (in-memory) + web on :3000, concurrently
```

Open http://localhost:3000 in two windows.

### Full stack with Postgres + Redis

```bash
docker compose up --build          # server on :4000 with persistence + scaling
npm run dev -w liveboard-web       # web on :3000
```

### Scripts

| Command                     | What it does                              |
| --------------------------- | ----------------------------------------- |
| `npm run dev`               | Server + web together with live reload    |
| `npm test`                  | Vitest unit tests (domain core, history, rate limiter) |
| `npm run typecheck`         | Strict TypeScript across all workspaces   |
| `npm run build`             | Production builds                         |

## HTTP API

| Endpoint                          | Auth     | Description                                    |
| --------------------------------- | -------- | ---------------------------------------------- |
| `POST /api/auth/register`         | —        | Create an account, returns `{ token, account }`|
| `POST /api/auth/login`            | —        | Sign in, returns `{ token, account }`          |
| `GET /api/auth/me`                | Bearer   | Current account                                |
| `GET /api/boards`                 | Bearer   | Boards you own or joined (with your role)      |
| `POST /api/boards`                | Bearer   | Create a board (you become owner)              |
| `POST /api/boards/:id/invites`    | Owner    | Create an invite link, or add a user by email  |
| `GET /api/invites/:token`         | —        | Preview an invite (board name + role)          |
| `POST /api/invites/:token/accept` | Bearer   | Join the board with the invite's role          |
| `GET /api/boards/:id/export`      | Access   | Download the board as JSON                     |
| `GET /health`                     | —        | Liveness + uptime                              |
| `GET /metrics`                    | —        | Connections, mutations, rate-limit counters    |

All real-time traffic runs over typed Socket.io events — see `shared/src/types.ts` for the full event contract.

## Deploy

1. **Server → Railway/Fly/Render:** build with `docker build -f server/Dockerfile .` from the repo root. Add `JWT_SECRET` (required in production), `REDIS_URL`, `DATABASE_URL`, and `CORS_ORIGINS=https://your-app.vercel.app`.
2. **Web → Vercel:** root directory `web/`, env `NEXT_PUBLIC_SOCKET_URL=https://your-server-url`.

## Test it

- `npm test` — 48 unit tests over the board ops engine, checklists/WIP/templates, membership rules, auth utils, undo history and rate limiter.
- Two tabs, drag the same card simultaneously → both converge to the server's ordering.
- Create an account, make a board, copy a viewer invite link into an incognito window → the second account joins read-only; promote them to editor from the Members panel and watch their UI unlock live.
- Remove a member while they have the board open → they are kicked instantly.
- Press `Ctrl+Z` after someone else's change → everyone sees the undo (server-side history) — but sharing settings never revert.
- Spam actions → the server answers with a rate-limit toast; `/metrics` counts it.
- Kill Redis in a multi-instance deploy → app degrades to per-instance rooms, no crash.
