# Deploying Synq for free

The whole system runs on three free tiers — no credit card needed for any of them:

| Piece                          | Host                  | Free tier                                    |
| ------------------------------ | --------------------- | -------------------------------------------- |
| Web app (Next.js)              | **Vercel**            | Unlimited hobby deploys                      |
| API + Socket.io + WebRTC relay | **Render**            | 1 free web service (750 h/month)             |
| PostgreSQL                     | **Neon**              | 0.5 GB storage, never expires                |
| Redis                          | *not needed*          | Only used for multi-instance scaling — skipped |

Deploy in this order: **Neon → Render → Vercel**, because each step needs a value
from the previous one.

---

## 1. Database — Neon (5 min)

1. Sign up at [neon.tech](https://neon.tech) (GitHub login works).
2. Create a project — name it `synq`, pick the region closest to you.
3. On the project dashboard click **Connect** and copy the **pooled connection
   string**. It looks like:

   ```
   postgresql://neondb_owner:xxxx@ep-xxxx-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require
   ```

Keep it handy — that's your `DATABASE_URL`. The server creates all tables
automatically on first boot, so no migration step is needed.

---

## 2. API server — Render (10 min)

1. Sign up at [render.com](https://render.com) with your GitHub account.
2. **New → Blueprint** and select the `alirazahub/liveboard` repo. Render reads
   `render.yaml` from the repo root and pre-fills everything (free plan, health
   check, start command).
3. When prompted for environment variables:
   - `DATABASE_URL` → paste the Neon connection string from step 1.
   - `CORS_ORIGINS` → put `http://localhost:3000` for now; you'll replace it
     with the Vercel URL in step 4.
   - `JWT_SECRET` is generated automatically by Render.
4. Click **Apply** and wait for the first deploy (~2–3 min).
5. Copy the service URL, e.g. `https://youngest-cyndie-alirazahub-3fec3e17.koyeb.app`, and verify
   `https://youngest-cyndie-alirazahub-3fec3e17.koyeb.app/health` returns `{"status":"ok",...}`.

> Render may ask for a credit card to verify new accounts (it never charges on
> the free plan). If you'd rather not enter one, use the Koyeb alternative
> below.

### Alternative: Koyeb (no credit card)

Koyeb's free tier works without a card when it can verify you automatically —
signing up with GitHub SSO usually does the trick.

1. Sign up at [koyeb.com](https://www.koyeb.com) with GitHub.
2. **Create Web Service → GitHub** → pick the `liveboard` repo, branch `main`.
3. Configure:
   - **Build command**: `npm ci`
   - **Run command**: `npm run start -w liveboard-server`
   - **Instance**: Free (Frankfurt or Washington D.C.)
   - **Health check path**: `/health` (leave the port at Koyeb's default — the
     server reads `PORT` from the environment)
4. Environment variables: same as Render above, plus `JWT_SECRET` — Koyeb has
   no generate button, so create one locally and paste it:

   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

5. Deploy and note your URL, e.g. `https://youngest-cyndie-alirazahub-3fec3e17.koyeb.app` — use it
   everywhere the guide says "Render URL". The free instance scales to zero
   after ~1 h idle (same cold-start behaviour as Render).

---

## 3. Web app — Vercel (5 min)

1. Sign up at [vercel.com](https://vercel.com) with GitHub.
2. **Add New → Project** and import `alirazahub/liveboard`.
3. In the import screen:
   - **Root Directory** → set to `web` (Vercel detects the npm workspace and
     installs from the repo root automatically).
   - **Framework Preset** → Next.js (auto-detected).
   - **Environment Variables** → add:

     | Name                     | Value                                      |
     | ------------------------ | ------------------------------------------ |
     | `NEXT_PUBLIC_SOCKET_URL` | `https://youngest-cyndie-alirazahub-3fec3e17.koyeb.app` (from step 2, **no trailing slash**) |

4. Click **Deploy**. You'll get a URL like `https://liveboard-web.vercel.app`.

---

## 4. Connect the two (2 min)

Back in Render → your service → **Environment**:

- Set `CORS_ORIGINS` to your Vercel URL, e.g.
  `https://liveboard-web.vercel.app`
  (comma-separate if you want to keep localhost too:
  `https://liveboard-web.vercel.app,http://localhost:3000`).

Save — Render redeploys automatically. Once it's live, open the Vercel URL,
register an account, and everything (boards, chat, meetings, notifications)
works end to end.

---

## 5. Optional — seed demo data into production

The seed scripts respect `DATABASE_URL`, so you can populate Neon from your
machine:

```powershell
$env:DATABASE_URL = "<your neon connection string>"
npm run seed -w liveboard-server        # core users + boards
npm run seed:more -w liveboard-server   # extra acme.dev data
```

All seeded accounts use the password `password123`.

---

## Free-tier caveats (worth knowing)

- **Cold starts.** Render's free service spins down after ~15 minutes of no
  traffic; the next request takes ~50 s to wake it. Fine for demos and
  portfolio reviews. A free [cron-job.org](https://cron-job.org) ping to
  `/health` every 10 minutes keeps it warm during the day.
- **Uploaded avatars are ephemeral.** Render's free disk is wiped on every
  deploy/restart, so profile pictures uploaded to `server/uploads/` disappear
  after a redeploy. Everything else (boards, messages, users) lives in Neon and
  persists. If this ever matters, move uploads to Cloudinary's free tier.
- **One server instance.** Redis is only needed to fan out Socket.io events
  across multiple instances; a single free instance doesn't need it, so
  `REDIS_URL` stays unset.
- **Neon auto-suspend.** The free database sleeps when idle and wakes in
  ~500 ms on the next query — you won't notice.

## Updating the deployment — release-based (recommended)

Production deploys are triggered by **publishing a GitHub Release**, not by
pushing to `main`. The `.github/workflows/release-deploy.yml` workflow deploys
the web app to Vercel and redeploys the API on Koyeb whenever a release is
published.

### One-time setup

1. **Vercel — stop push deploys.** Already done in the repo:
   `web/vercel.json` sets `git.deploymentEnabled.main = false`, so pushes to
   `main` no longer create production deploys (branch previews still work).

2. **Koyeb — turn off autodeploy.** Koyeb dashboard → your service →
   **Settings → Source** → disable **Autodeploy**. Without this, Koyeb still
   redeploys on every push to `main`.

3. **Add GitHub Actions secrets** (repo → Settings → Secrets and variables →
   Actions → New repository secret):

   | Secret | Where to get it |
   | ------ | --------------- |
   | `VERCEL_TOKEN` | vercel.com → Account Settings → Tokens → Create |
   | `VERCEL_ORG_ID` | run `npx vercel link` in `web/` once, then read `.vercel/project.json` — or Project Settings → General |
   | `VERCEL_PROJECT_ID` | same place as the org ID |
   | `KOYEB_API_TOKEN` | app.koyeb.com → Account settings → API → Create token |
   | `KOYEB_SERVICE_ID` | the ID in your Koyeb service page URL (or `koyeb services list`) |

### Shipping a release

```powershell
# merge dev → main via PR first, then from the GitHub UI:
#   Releases → Draft a new release → tag e.g. v2.1.0 (target: main) → Publish
# or with the CLI:
gh release create v2.1.0 --target main --generate-notes
```

Publishing the release kicks off the workflow: Vercel builds and promotes the
tagged commit to production, and Koyeb rebuilds the server from `main` (so
always create releases from the `main` head). Watch progress in the repo's
**Actions** tab.
