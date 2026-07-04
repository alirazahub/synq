# Synq — developer guide

Everything you need to run, understand and extend Synq locally. For the
product overview see [README.md](./README.md); for production deployment see
[DEPLOY.md](./DEPLOY.md).

## Stack

TypeScript (strict) · Next.js 15 · React 19 · Node/Express · Socket.io ·
Zod · JWT · PostgreSQL (JSONB) · Redis · WebRTC · Vitest · Docker

## Repository layout

```
liveboard/               npm workspaces monorepo (product name: Synq)
├── shared/              @liveboard/shared — domain types, Zod schemas, socket event maps
├── server/              Express + Socket.io API: auth, boards, chat, meetings,
│                        calendar, notifications, admin, seeders, unit tests
├── web/                 Next.js app — all pages, components, hooks
├── docker-compose.yml   Postgres + Redis + server in one command
├── render.yaml          Render blueprint for the API server
└── .github/workflows/   CI: typecheck, tests, web build, Docker build
```

## Quick start (zero setup)

Requires Node 20+.

```bash
npm install
npm run dev        # API on :4000 (in-memory store) + web on :3000
```

Open http://localhost:3000 and register any account. With no `DATABASE_URL`
the server uses an in-memory store — perfect for a quick look, but data is
lost on restart.

## Full stack with Postgres + Redis

### Option A — Docker

```bash
docker compose up --build          # Postgres + Redis + API on :4000
npm run dev -w liveboard-web       # web on :3000
```

### Option B — your own Postgres/Redis

Copy the env template and point it at your services:

```bash
cp server/.env.example server/.env
```

```dotenv
PORT=4000
CORS_ORIGINS=http://localhost:3000
DATABASE_URL=postgres://liveboard:liveboard@localhost:5432/liveboard
# REDIS_URL=redis://localhost:6379   # optional — only for multi-instance
JWT_SECRET=dev-only-secret-change-me
```

The server creates all tables automatically on first boot — there is no
migration step. No `REDIS_URL` simply means single-instance mode.

## Demo data (seeders)

Three seeders build a realistic `acme.dev` organization (all passwords are
`password123`; `ali@acme.dev` is the org superadmin):

```bash
npm run seed -w liveboard-server        # 8 users, boards, channels, calendar
npm run seed:more -w liveboard-server   # +4 users, +3 boards, more chats/events
npm run seed:chat -w liveboard-server   # ~330-message DM history (tests chat pagination)
```

Each seeder is idempotent — it refuses to run twice. They use `DATABASE_URL`
from `server/.env` (or the environment, which takes precedence — be careful
not to point them at production by accident).

## Scripts

| Command | What it does |
| ------- | ------------ |
| `npm run dev` | API + web together with live reload |
| `npm run build` | Production builds for all workspaces |
| `npm run typecheck` | Strict TypeScript across all workspaces |
| `npm test` | Vitest unit tests (board ops, history, auth, rate limiter) |
| `npm run format` | Prettier over the whole repo |

## Architecture

```
 Browser (Next.js)
    │  typed Socket.io events + REST (shared TS contracts from @liveboard/shared)
    ▼
 API server (Node/Express + Socket.io)
    ├── JWT auth (socket handshake + REST bearer), role checks on every event
    ├── Zod validation + token-bucket rate limiting per socket
    ├── Board ops engine (pure functions, unit-tested) + undo/redo snapshots
    ├── Chat/meetings/calendar/notifications + reminder scheduler
    ├── WebRTC signaling relay (media itself is peer-to-peer)
    ├── Redis pub/sub adapter   → horizontal scaling across instances
    └── PostgreSQL (JSONB)      → users, boards, conversations, events, …
```

Key design decisions:

- **Server-authoritative state.** Every board mutation rebroadcasts the full
  board, so concurrent edits resolve deterministically; undo/redo restores a
  snapshot as just another authoritative broadcast.
- **Graceful degradation.** No `DATABASE_URL` → in-memory store. No
  `REDIS_URL` → single instance. The app runs in one command and upgrades to
  production infra via env vars only.
- **Validation at the boundary.** Every socket event and REST payload is
  parsed with Zod before touching domain logic.
- **Chat history pagination.** `GET /api/conversations/:id/messages` is
  cursor-paginated (`?limit=50&before=<ts>`); the client opens on the newest
  page and lazy-loads older pages on scroll-up.
- **Debounced persistence & volatile cursors.** Rapid drags coalesce into one
  Postgres write per 400 ms per board; cursor packets are volatile and
  throttled so presence never contends with data.

## HTTP API (selection)

| Endpoint | Auth | Description |
| -------- | ---- | ----------- |
| `POST /api/auth/register` / `login` | — | Returns `{ token, account }` |
| `GET /api/auth/me` | Bearer | Current account |
| `GET/POST /api/boards` | Bearer | List / create boards |
| `POST /api/boards/:id/invites` | Owner | Invite link or direct email invite |
| `GET /api/conversations` | Bearer | Your channels, groups and DMs |
| `GET /api/conversations/:id/messages` | Member | Paginated history (`limit`, `before`) |
| `POST /api/meetings` | Bearer | Create an instant meeting |
| `GET/POST /api/events` | Bearer | Calendar events |
| `GET/POST /api/reminders` | Bearer | Personal reminders |
| `GET /api/admin/users` | Superadmin | User management |
| `GET /health` · `GET /metrics` | — | Liveness · counters |

All real-time traffic runs over typed Socket.io events — see
`shared/src/types.ts` for the full contract.

## Testing

```bash
npm test              # unit tests (Vitest)
npm run typecheck     # strict TS across shared/server/web
```

Manual checks worth doing:

- Two tabs on the same board, drag the same card → both converge.
- Viewer invite link in incognito → read-only; promote to editor → UI unlocks live.
- `/meet` in a chat → lobby with mic/cam preview → screen share between two tabs.
- Calendar reminder one minute out → toast + inbox + sound when it fires.

## Contribution workflow

- Branch from and commit to **`dev`**; open a PR into **`main`** — merges only via PR.
- Merging to `main` does **not** deploy anything. Production ships only when a
  GitHub Release is published (see `.github/workflows/release-deploy.yml` and
  the release section of [DEPLOY.md](./DEPLOY.md)).
- Before pushing: `npm run typecheck && npm test`.

## Deployment

Free-tier production setup (Vercel for web, Koyeb or Render for the API,
Neon for Postgres) is documented step-by-step in [DEPLOY.md](./DEPLOY.md).
