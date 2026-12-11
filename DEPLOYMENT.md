# Deployment — Free Cloud (GitHub Actions + Neon)

Jojo's News runs entirely for **$0/month**: a free always-on Postgres on
[Neon](https://neon.tech), and [GitHub Actions](https://docs.github.com/actions)
as the scheduler. There is **no server to run** — the daily pipeline
(aggregate → summarize → email) runs as one scheduled Action and exits.

```
GitHub Actions (cron, free)  ──runs──►  npm run task -- digest
                                          │
                    aggregate ► summarize (Gemini) ► email (Resend)
                                          │
                                     Neon Postgres (free)
```

---

## One-time setup (~15 min)

### 1. Create a free Neon Postgres

1. Sign up at https://neon.tech (free tier, no card).
2. Create a project (any name, e.g. `jojos-news`). A database is created for you.
3. On the project dashboard, click **Connect** and copy the **connection string**.
   It looks like:
   ```
   postgresql://USER:PASSWORD@ep-xxxx-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require
   ```
   Use the **pooled** connection string (host contains `-pooler`) if offered.

### 2. Add GitHub secrets

In your repo: **Settings → Secrets and variables → Actions → New repository secret**.
Add these **secrets**:

| Secret | Value |
|--------|-------|
| `DATABASE_URL` | the Neon connection string from step 1 |
| `GEMINI_API_KEY` | your Google AI Studio key |
| `RESEND_API_KEY` | your Resend API key |
| `EMAIL_FROM` | `onboarding@resend.dev` (or your verified domain). A bare address gets the display name "Jojo's News" added (override with the `EMAIL_FROM_NAME` env var) |
| `EMAIL_TO` | the address to receive the digest |

Optional **secrets** to enable Reddit as a news source (free — register a
**script** app at https://www.reddit.com/prefs/apps):

| Secret | Value |
|--------|-------|
| `REDDIT_CLIENT_ID` | the string under the app name |
| `REDDIT_CLIENT_SECRET` | the app's `secret` |
| `REDDIT_USERNAME` | your Reddit username |
| `REDDIT_PASSWORD` | your Reddit password |

Reddit is skipped automatically if these are absent. X/Twitter stays a dormant
placeholder — its API's read access is paid-only (~$200/mo), so it's off by default.

Optional **variable** (Variables tab, not Secrets):

| Variable | Value | Effect |
|----------|-------|--------|
| `DRY_RUN_EMAIL` | `true` | Preview only — logs the email instead of sending. Leave unset to send for real. |

> ⚠️ **Resend free tier:** with `onboarding@resend.dev` and no verified domain,
> `EMAIL_TO` must be the email your Resend account is registered under. To send
> elsewhere, verify a real domain (see `EMAIL_SETUP_GUIDE.md`). Firebase/Vercel
> platform subdomains can't be verified for email.

### 3. Create the database schema

1. Go to the **Actions** tab → **DB Migrate (manual)** → **Run workflow**.
2. Wait for the green check. This creates all tables on Neon.
   (Re-running DROPs and recreates every table — only run it again to reset.)

### 4. Test the pipeline

1. Actions tab → **Daily Digest** → **Run workflow**.
2. Watch the logs: you should see aggregation, then a Gemini summary, then
   `✓ Daily email sent successfully`.
3. Check your inbox (and spam) — the digest should arrive within a minute.

Done. From now on it runs **automatically every day**.

---

## Schedule & timing

**The on-time start comes from Cloudflare, not GitHub.** GitHub's `schedule:` trigger
is best-effort: in Nov/Dec 2026 the 02:13 UTC cron started 7–14 hours late and
occasionally not at all. A `workflow_dispatch` through the API starts within seconds,
so a tiny Cloudflare Worker ([trigger-worker/](trigger-worker/)) fires it:

- Cron `30 4,5,6 * * *` (UTC); the worker only acts when it is **06:30 or 07:30 in
  Berlin**, so the time is right in both CET and CEST. The 07:30 run is a retry: the
  digest checks `email_logs` first and exits early if the mail already went out.
- The workflow keeps one GitHub cron, `13 6 * * *`, purely as a backup if the worker
  breaks. Whenever it actually starts, the same guard stops it from sending twice.

To change the time, edit `BERLIN_HOURS` (and the cron hours to match) in
`trigger-worker/wrangler.jsonc`, then redeploy. Manual runs from the Actions tab
work any time.

### Setting up / redeploying the trigger worker

1. Create a **fine-grained GitHub token**: Settings → Developer settings → Fine-grained
   tokens → repository access *only* `jojos-news`, permission **Actions: Read and
   write**. Pick a long expiry and note when it expires: an expired token means the
   digest falls back to GitHub's late cron.
2. ```bash
   cd trigger-worker
   npm install
   npx wrangler login              # once per machine
   npx wrangler deploy
   npx wrangler secret put GITHUB_TOKEN   # paste the token
   ```
3. Check: Cloudflare dashboard → Workers → `jojos-news-trigger` → Logs, or the
   Actions tab the next morning (event `workflow_dispatch` at ~06:30 Berlin).

- **Keep the repo public, or watch your minutes.** Private repos on the Free plan share
  one 2,000 min/month pool across *all* your private repos. A single frequently-scheduled
  workflow elsewhere can exhaust it, and then every workflow — including this digest —
  refuses to start with *"The job was not started because recent account payments have
  failed or your spending limit needs to be increased."* Public repos are exempt.
- GitHub **disables scheduled workflows after 60 days of no repo activity**. Any
  commit re-arms them.

## Running tasks individually

`npm run task -- <name>` where name is `aggregate`, `summarize`, `email`, or
`digest` (default). Useful for debugging via **workflow_dispatch** or locally.

## Cost

| Component | Tier | Cost |
|-----------|------|------|
| Cloudflare Workers | Free (one cron trigger) | $0 |
| GitHub Actions | Free — **unlimited on public repos**; private repos share ~2000 min/mo | $0 |
| Neon Postgres | Free tier | $0 |
| Google Gemini | Free API tier (`gemini-flash-latest`) | $0 |
| Resend | Free tier (3,000 emails/mo) | $0 |

## Limitations

- **No live web dashboard** in this setup (there's no always-on backend). The
  email is the product. To view data, query Neon directly or add a serverless
  read API later.
- **Failures are logged, not alerted.** A failed run shows red in the Actions
  tab; check there if an email doesn't arrive. Add retry/alerting later if needed.
