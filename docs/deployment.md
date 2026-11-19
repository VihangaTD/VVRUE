# Deploying VVRUE

VVRUE runs on **Vercel** (Next.js) with a **managed PostgreSQL** database, plus Stripe, PayPal, Cloudinary, and Resend. This guide covers a first production launch and day-to-day operations. Use it with [deployment-checklist.md](deployment-checklist.md) and the [user acceptance test plan](uat-plan.md).

> **Payments are never switched to live mode for you.** Live Stripe and PayPal credentials are only ever entered by hand in the Vercel dashboard. A production deployment refuses test or sandbox credentials unless you set `ALLOW_TEST_PAYMENTS=1` on purpose (see [Production guard](#production-guard)).

Contents:

1. [Architecture and requirements](#1-architecture-and-requirements)
2. [Database (managed PostgreSQL)](#2-database-managed-postgresql)
3. [Vercel project and environment](#3-vercel-project-and-environment)
4. [Production Prisma migration workflow](#4-production-prisma-migration-workflow)
5. [Backups and restore](#5-backups-and-restore)
6. [Admin account (password hash)](#6-admin-account-password-hash)
7. [Stripe (live webhooks)](#7-stripe-live-webhooks)
8. [PayPal (production)](#8-paypal-production)
9. [Cloudinary (production)](#9-cloudinary-production)
10. [Resend (DNS verification)](#10-resend-dns-verification)
11. [Custom domain](#11-custom-domain)
12. [Monitoring and logging](#12-monitoring-and-logging)
13. [Error alerting](#13-error-alerting)
14. [Rollback](#14-rollback)
15. [Launch content](#15-launch-content)

---

## 1. Architecture and requirements

| Piece         | Production choice                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------ |
| App           | Vercel, **Pro plan or higher**. The Hobby plan is for non-commercial use and only allows daily cron jobs.    |
| Database      | Managed PostgreSQL 16+ with a pooled endpoint: Neon (Vercel Marketplace), Supabase, Prisma Postgres, or RDS. |
| Scheduled job | Vercel Cron → `GET /api/cron/release-expired` every 5 minutes (`vercel.json`).                               |
| Card payments | Stripe (Payment Element on `/checkout`).                                                                     |
| PayPal        | PayPal JS SDK v6 + Orders API v2.                                                                            |
| Media         | Cloudinary (signed uploads, `f_auto,q_auto` delivery).                                                       |
| Email         | Resend from a verified domain.                                                                               |

Put the database and the Vercel functions in the **same region**: Vercel → Project → Settings → Functions → Region, for example `iad1` next to a `us-east-1` database. A cross-region database adds latency to every page and checkout step.

What runs where:

- `vercel.json` installs with `pnpm install --frozen-lockfile`. `postinstall` runs `prisma generate`.
- The build runs `pnpm vercel-build` (`prisma migrate deploy && next build`).
- The cron job runs every 5 minutes. It:
  - expires unpaid checkouts and returns their stock;
  - closes their Stripe sessions;
  - delivers and retries queued emails and sends review invitations;
  - purges expired admin sessions and rate-limit windows, and cleans up orphaned review photos.
- **The build needs a reachable, migrated database.** It prerenders the storefront: product, collection and page routes, the sitemap, and the header and footer.

## 2. Database (managed PostgreSQL)

1. Create a **production** database. For **previews**, create a separate database (or a Neon branch). Never point previews at production: they run migrations and prerender against that database.
2. Copy two connection strings:
   - **`DATABASE_URL`**: the **pooled** endpoint, used by the app at runtime.
     - Neon: the `-pooler` host.
     - Supabase: the transaction pooler, port 6543.
     - Prisma Postgres: the pooled URL.
   - **`DIRECT_URL`**: the **direct** (unpooled) endpoint, used by `prisma migrate deploy`, which takes advisory locks.
   - Both must use TLS (`sslmode=require`; `sslmode=disable` is refused in production).
3. Optional: set `DATABASE_POOL_MAX`, the connections per server instance (default 5). Make sure _instances × pool size_ stays below the provider's connection limit. The pooled endpoint absorbs bursts.
4. Don't run the demo seed in production. `pnpm db:seed` refuses unless `ALLOW_DEMO_SEED=1`. A fresh store starts empty and you add products in the admin.

## 3. Vercel project and environment

1. Push the repository to GitHub, GitLab or Bitbucket, then **Vercel → Add New → Project → Import**. The framework preset is Next.js; `vercel.json` sets the install and build commands.
2. Add the environment variables below under **Settings → Environment Variables**:
   - Scope each one to **Production** and/or **Preview**.
   - Mark the secrets **Sensitive**.
   - `NEXT_PUBLIC_*` values are built into the browser bundle, so **redeploy after changing them**.
3. Before the first production deploy, check the values locally:

   ```bash
   vercel env pull .env.production.local --environment=production
   pnpm check:production-env .env.production.local
   rm .env.production.local   # it contains secrets
   ```

   The script prints key names and problems, never secret values. It also lists warnings, such as monitoring not being set up.

### Production variables

| Variable                                                        | Production value                                                                                | Preview                                  |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------- |
| `DATABASE_URL`                                                  | Pooled production URL                                                                           | Preview database (pooled)                |
| `DIRECT_URL`                                                    | Direct production URL                                                                           | Preview database (direct)                |
| `NEXT_PUBLIC_SITE_URL`                                          | `https://your-domain.com` (bare origin, https)                                                  | Leave unset or use the preview URL       |
| `NEXT_PUBLIC_DEFAULT_CURRENCY`                                  | `USD` (the store currency)                                                                      | Same                                     |
| `AUTH_SECRET`                                                   | 32+ random characters ([§6](#6-admin-account-password-hash))                                    | A _different_ value                      |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD_HASH`                            | Owner's email and Argon2id hash ([§6](#6-admin-account-password-hash))                          | Separate test credentials                |
| `CRON_SECRET`                                                   | 32+ random characters; Vercel Cron sends it as a Bearer token                                   | Any                                      |
| `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`                   | `sk_live_…` / `pk_live_…`, **entered by hand when you go live** ([§7](#7-stripe-live-webhooks)) | `sk_test_…` / `pk_test_…`                |
| `STRIPE_WEBHOOK_SECRET`                                         | `whsec_…` of the **live** endpoint                                                              | Test-mode endpoint secret                |
| `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID` | Live REST app ([§8](#8-paypal-production))                                                      | Sandbox app                              |
| `PAYPAL_ENVIRONMENT`                                            | `live`, **set by hand when you go live**                                                        | `sandbox`                                |
| `RESEND_API_KEY`, `EMAIL_FROM`, `RESEND_WEBHOOK_SECRET`         | [§10](#10-resend-dns-verification)                                                              | A Resend key; set `EMAIL_TEST_RECIPIENT` |
| `ADMIN_NOTIFICATION_EMAIL`                                      | Inbox for new orders and contact messages                                                       | Your inbox                               |
| `CLOUDINARY_*`, `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME`             | Production cloud ([§9](#9-cloudinary-production))                                               | A separate dev/test cloud                |
| `REVIEW_TOKEN_SECRET`                                           | 32+ random characters (keeps review links valid if `AUTH_SECRET` rotates)                       | Any                                      |
| `MONITORING_WEBHOOK_URL`, `MONITORING_WEBHOOK_TOKEN`            | [§13](#13-error-alerting)                                                                       | Optional                                 |
| `LOG_LEVEL`                                                     | Unset (`info`) or `warn`                                                                        | `debug` if needed                        |

Generate secrets with `openssl rand -base64 48`, or with `pnpm admin:hash-password --with-secret` for `AUTH_SECRET`.

**Never set these in production.** The production guard refuses them:

- `STRIPE_API_BASE_URL`, `PAYPAL_API_BASE_URL`, `CLOUDINARY_API_BASE_URL`, `RESEND_BASE_URL` (mock servers for tests);
- `EMAIL_TEST_RECIPIENT`, which would send every customer email to one inbox;
- `SKIP_ENV_VALIDATION`.

### Production guard

On a Vercel production deployment (`VERCEL_ENV=production`), env validation in `lib/env.ts` applies the rules in `lib/env-production.ts`. **The build and the server refuse to start** if any of these are true:

- `NEXT_PUBLIC_SITE_URL` isn't a public https origin.
- A required secret or integration key is missing.
- A mock API host, `EMAIL_TEST_RECIPIENT` or `SKIP_ENV_VALIDATION` is set.
- The database is local or has TLS disabled.
- The Stripe keys come from different modes.
- Stripe or PayPal is still in test or sandbox mode, unless `ALLOW_TEST_PAYMENTS=1`.

For a soft launch on the real domain with test payments, set `ALLOW_TEST_PAYMENTS=1`. Remove it once you have switched to live credentials. `pnpm check:production-env` warns while it is set. To apply the same rules on another host, set `ENFORCE_PRODUCTION_ENV=1`.

## 4. Production Prisma migration workflow

Migrations live in `prisma/migrations/` and are plain SQL, reviewed in pull requests. There are hand-written CHECK constraints and triggers; see [database.md](database.md).

**Making a schema change (development):**

1. Edit `prisma/schema.prisma`.
2. Create the migration with `pnpm db:migrate --name <change>`, or `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` into a new folder. Review the SQL.
3. Run `pnpm test:integration`. It applies every migration to a fresh `_test` database.
4. Commit the migration together with the code that uses it.

**Deploying:**

- Each Vercel build runs `prisma migrate deploy` (through `DIRECT_URL`) before `next build`.
  - It applies only pending migrations, in order, and records them in `_prisma_migrations`.
  - It never resets data or generates migrations.
  - If a migration fails, the build fails and the current deployment keeps serving.
- The deployment that is already serving keeps running against the migrated database until the new one is promoted. A rollback ([§14](#14-rollback)) also runs old code on the new schema. So **every migration must be backward compatible** with the code before it (expand, then contract):
  - **Add** columns as nullable or with a default. **Add** tables and indexes freely; build large indexes with `CREATE INDEX CONCURRENTLY` in their own migration.
  - **Rename or remove** in two releases:
    1. Add the new column and write to both; deploy.
    2. Backfill.
    3. Switch reads; deploy.
    4. Drop the old column in a later release.
  - Never edit a migration that has already been applied anywhere. Add a new one.
- For risky migrations (data rewrites, large tables): take a backup or note the PITR timestamp ([§5](#5-backups-and-restore)), then run `pnpm db:deploy` yourself against `DIRECT_URL` before promoting.
- To check the state: `DATABASE_URL=<direct url> pnpm prisma migrate status`.
- If a migration failed halfway:
  1. Fix the cause.
  2. Mark it with `prisma migrate resolve --rolled-back <name>` (or `--applied` if you completed it by hand).
  3. Redeploy.

## 5. Backups and restore

**Provider backups (primary).** Turn on point-in-time recovery (PITR) with at least 7 days of retention:

- **Neon:** history retention (restore a branch to a timestamp).
- **Supabase:** daily backups plus the PITR add-on.
- **RDS:** automated backups.

**Logical backups (secondary, off-provider).** Run a daily job, for example a GitHub Action or a cron on any machine:

```bash
# Uses the DIRECT url. Custom format, compressed; excludes nothing.
pg_dump "$DIRECT_URL" --format=custom --no-owner --no-privileges \
  --file "vv-$(date -u +%Y%m%dT%H%MZ).dump"
```

Store dumps encrypted, for example in S3 with SSE and a lifecycle rule (30 daily and 12 monthly copies). Dumps contain customer names, addresses and emails, so restrict who can read them.

**Restore drill.** Do this before launch, then quarterly:

```bash
createdb vv_restore_check                       # or a new Neon branch / Supabase project
pg_restore --no-owner --no-privileges --dbname "postgresql://…/vv_restore_check" vv-YYYYMMDDTHHMMZ.dump
DATABASE_URL="postgresql://…/vv_restore_check" pnpm prisma migrate status   # "Database schema is up to date"
psql "postgresql://…/vv_restore_check" -c 'select count(*) from "Order";'
```

**Restoring production:**

1. Pause traffic. Either enable **Vercel → Settings → Deployment Protection** for production, or have `NEXT_PUBLIC_SITE_URL` point to a maintenance deploy.
2. Restore to a **new** database or branch at the chosen time. Never restore over the live one.
3. Run `prisma migrate status` against it.
4. Point `DATABASE_URL` and `DIRECT_URL` at it, then redeploy.
5. Reconcile payments taken after the restore point from the Stripe and PayPal dashboards. Webhook redelivery can replay them: open each event in the provider dashboard and choose **Resend**.

Media lives in Cloudinary ([§9](#9-cloudinary-production)), not in the database. A database restore doesn't affect images.

## 6. Admin account (password hash)

The single owner account comes from environment variables. The password itself is never stored or sent anywhere.

1. On **your own machine**, run:

   ```bash
   pnpm admin:hash-password --with-secret
   ```

   - It asks for the password twice, without echo. Use 16+ characters from a password manager.
   - It prints `ADMIN_PASSWORD_HASH` (Argon2id) and a fresh `AUTH_SECRET`.

2. In Vercel, set these for **Production** only and mark them **Sensitive**:
   - `ADMIN_EMAIL`
   - `ADMIN_PASSWORD_HASH`: paste the **raw** hash starting with `$argon2id$`. Vercel needs no `\$` escaping; escaping is only for `.env` files.
   - `AUTH_SECRET`
3. Redeploy, then sign in at `https://your-domain.com/admin/login`.

Notes:

- **Rotating:** changing `ADMIN_PASSWORD_HASH`, `AUTH_SECRET` or `ADMIN_SESSION_VERSION` (any new value) signs out every admin session at once. Do this if a device is lost.
- Sign-in is rate limited per IP and per email, and every attempt is audited (Admin → Audit Logs).
- Preview deployments must use **different** admin credentials and a different `AUTH_SECRET`.

## 7. Stripe (live webhooks)

Do this only when the business is ready to take real payments. **Nothing here happens automatically.**

1. In the Stripe Dashboard, activate the account: business details, bank account, and statement descriptor.
2. Switch to **live mode**. Under **Developers → API keys**, copy the publishable key (`pk_live_…`) and create or reveal the secret key (`sk_live_…`). A restricted key isn't supported.
3. Go to **Developers → Webhooks → Add endpoint**:
   - URL: `https://your-domain.com/api/webhooks/stripe`
   - API version: **`2026-09-30.endive`**, the version the `stripe` SDK in this repo is pinned to.
   - Events:
     - `checkout.session.completed`
     - `checkout.session.async_payment_succeeded`
     - `checkout.session.async_payment_failed`
     - `checkout.session.expired`
     - `payment_intent.payment_failed`
     - `refund.created`
     - `refund.updated`
   - Copy the endpoint's **signing secret** (`whsec_…`).
4. In Vercel **Production**, set:
   - `STRIPE_SECRET_KEY=sk_live_…`
   - `STRIPE_PUBLISHABLE_KEY=pk_live_…`
   - `STRIPE_WEBHOOK_SECRET=whsec_…`

   Remove `ALLOW_TEST_PAYMENTS` if PayPal is live too. Redeploy.

5. For Apple Pay and Google Pay, go to **Settings → Payment method domains** and add `your-domain.com` (and `www.` if used). Stripe verifies the domain.
6. Verify the setup:
   - Place a small real order with a real card, then refund it from Admin → Orders.
   - In Stripe → Webhooks → your endpoint, every delivery should show **200**.
7. Keep test keys and a test-mode endpoint (pointed at a preview URL, or at `stripe listen` locally) for Preview and development.

Webhook behaviour:

- Deliveries are verified against the raw body and processed once per event id.
- A failure returns 500 and Stripe retries for up to 3 days.
- A delivery that overlaps one still running gets 409 and is retried.
- A run that crashed is taken over by the next delivery after 10 minutes.
- Stripe emails the account owner if the endpoint keeps failing.

## 8. PayPal (production)

1. You need a **PayPal Business** account that is verified, linked to a bank, and eligible to receive payments in the store currency.
2. On developer.paypal.com, switch to **Live**, go to **Apps & Credentials → Create App** (type Merchant) and copy the **Client ID** and **Secret**.
3. In the app's **Webhooks** section, **Add Webhook**:
   - URL: `https://your-domain.com/api/webhooks/paypal`
   - Events:
     - `CHECKOUT.ORDER.APPROVED`
     - `PAYMENT.CAPTURE.COMPLETED`
     - `PAYMENT.CAPTURE.PENDING`
     - `PAYMENT.CAPTURE.DENIED`
     - `PAYMENT.CAPTURE.DECLINED`
     - `PAYMENT.CAPTURE.REFUNDED`
     - `PAYMENT.CAPTURE.REVERSED`
     - `CHECKOUT.ORDER.VOIDED`
   - Copy the **Webhook ID**.
4. In Vercel **Production**, set:
   - `PAYPAL_CLIENT_ID`
   - `PAYPAL_CLIENT_SECRET`
   - `PAYPAL_WEBHOOK_ID`
   - **`PAYPAL_ENVIRONMENT=live`**, entered by hand. The default is `sandbox`.

   Redeploy.

5. Verify the setup:
   - Pay a small order with a real PayPal account and refund it.
   - In the PayPal dashboard's **Webhooks events** list, every delivery should show success.
6. If the account or country isn't eligible, untick PayPal in **Admin → Settings → Payments** and remove its keys. Checkout then offers card only.

Each webhook is verified with PayPal's verify-webhook-signature API, using the exact body PayPal sent. Captures are verified server-side: the amount, currency and `custom_id` must match the order.

## 9. Cloudinary (production)

1. Use a **separate Cloudinary product environment** (cloud) for production, so development uploads and test deletes never touch live images.
2. Under **Settings → API Keys**, create a key for VVRUE. Set:
   - `CLOUDINARY_API_KEY`
   - `CLOUDINARY_API_SECRET`
   - `CLOUDINARY_CLOUD_NAME`
   - `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` (same value; it's built into image URLs, so redeploy after changing it)
   - optionally `CLOUDINARY_UPLOAD_FOLDER` (default `vv`, the folder from before the rebrand; existing uploads live there)
3. Under **Settings → Upload**, delete or disable **unsigned** upload presets. VVRUE only uses signed, server-authorized uploads with a fixed folder and allowed formats, and verifies every upload with the Admin API.
4. Under **Settings → Security**:
   - Restrict delivery types you don't use: block **Fetched URL** and other remote delivery types, so your cloud can't be used as an open image proxy.
   - Leave _strict transformations_ **off**. The storefront requests responsive `f_auto,q_auto,w_*` sizes on demand.
5. Turn on **backups** if your plan includes them (Settings → Backup).
6. Check the plan's transformation and bandwidth quotas against expected traffic. The CDN caches derived images.

The Content-Security-Policy already allows `res.cloudinary.com` and the upload API.

## 10. Resend (DNS verification)

1. In **Resend → Domains → Add domain**, add a sending subdomain such as `mail.your-domain.com`. A subdomain keeps marketing and transactional reputation apart from your root domain.
2. At your DNS provider, add **exactly** the records Resend shows, then click **Verify**:

   | Type | Name (example)                | Purpose                                                                |
   | ---- | ----------------------------- | ---------------------------------------------------------------------- |
   | MX   | `send.mail`                   | Bounce handling (feedback-smtp.*.amazonses.com)                        |
   | TXT  | `send.mail`                   | SPF: `v=spf1 include:amazonses.com ~all`                               |
   | TXT  | `resend._domainkey.mail`      | DKIM public key                                                        |
   | TXT  | `_dmarc` (on the root domain) | DMARC: start with `v=DMARC1; p=none; rua=mailto:dmarc@your-domain.com` |
   - Wait for **Verified**. DNS can take minutes to hours.
   - Once reports look clean for a few weeks, tighten DMARC to `p=quarantine`.

3. Create an API key (**Sending access**, limited to that domain). Full access also lets Admin → Notifications show whether the domain is verified. Set:
   - `RESEND_API_KEY`
   - `EMAIL_FROM="VVRUE <orders@mail.your-domain.com>"`
   - `ADMIN_NOTIFICATION_EMAIL`
4. Under **Resend → Webhooks → Add endpoint**, use `https://your-domain.com/api/webhooks/resend` with the events `email.delivered`, `email.bounced`, `email.complained`, `email.failed` and `email.suppressed`. Set its signing secret as `RESEND_WEBHOOK_SECRET`.
5. Make sure `EMAIL_TEST_RECIPIENT` is **not** set in Production.
6. Open **Admin → Notifications**. Every check should be green. Send a test email and check that it lands in the inbox, not spam (Gmail: _Show original_ → SPF, DKIM and DMARC all `PASS`).

## 11. Custom domain

1. Go to **Vercel → Project → Settings → Domains** and add `your-domain.com` and `www.your-domain.com`. Pick one as primary and redirect the other to it (308).
2. At your DNS provider, add the records Vercel shows, typically:
   - an `A` record for the apex pointing to Vercel's IP;
   - a `CNAME` for `www` pointing to Vercel's DNS target.

   Alternatively, move the nameservers to Vercel. The TLS certificate is issued automatically.

3. Set `NEXT_PUBLIC_SITE_URL=https://your-domain.com` (the primary, no trailing slash) for Production and **redeploy**. Canonical URLs, the sitemap, email links and payment return URLs use it.
4. If the domain changed after you created them, update the webhook URLs in Stripe, PayPal and Resend.
5. After launch, submit `https://your-domain.com/sitemap.xml` in Google Search Console.

HSTS is sent on every response, so serve the domain only over HTTPS from the start.

## 12. Monitoring and logging

**Logs**

- In production, the server writes **structured JSON lines**: level, time, message, context, `service: "vvrue"` and `env`.
- Secrets, tokens, connection strings and email addresses are masked before anything is written.
- `instrumentation.ts` reports every unhandled server error with its digest and route.
- Client error boundaries report to `/api/monitoring/client-error`.
- To read logs: **Vercel → Project → Logs**, filtered by level or route.
- Vercel keeps runtime logs only briefly, so for history add a **Log Drain** (Settings → Log Drains), for example Better Stack, Datadog or Axiom.
- `LOG_LEVEL=warn` reduces volume.

**Uptime**

- Monitor `GET https://your-domain.com/api/health` every 1–5 minutes with Better Stack, UptimeRobot, Checkly or similar.
  - It returns `200 {"status":"ok"}`, or `503 {"status":"degraded"}` when the database is unreachable.
- Also monitor `https://your-domain.com/` for a 200.

**Scheduled job**

- Under **Vercel → Project → Settings → Cron Jobs**, check that `/api/cron/release-expired` runs every 5 minutes with 200 responses.
- A 401 means `CRON_SECRET` is missing or wrong. A 503 means it isn't set.

**Business health**

- **Admin → Dashboard** shows orders needing attention, such as late payments and reversals.
- **Admin → Notifications** shows failed or queued emails, with retry.
- **Admin → Analytics** shows revenue, refunds and low stock.

**Provider dashboards:**

- Stripe → Webhooks (failed deliveries);
- PayPal → Webhooks events;
- Resend → Logs (bounces and complaints);
- Cloudinary → Usage.

## 13. Error alerting

1. Create an HTTP JSON endpoint that turns events into alerts. For example:
   - a **Better Stack** "HTTP" log source with an alert on `level = "error"`;
   - a Datadog HTTP intake;
   - a small relay to Slack or PagerDuty.

   VVRUE POSTs each error as JSON:

   ```json
   {
     "level": "error",
     "time": "…",
     "message": "[webhook] STRIPE checkout.session.completed evt_… failed",
     "context": { "…": "…" },
     "service": "vvrue",
     "env": "production"
   }
   ```

2. Set `MONITORING_WEBHOOK_URL`, and `MONITORING_WEBHOOK_TOKEN` if the receiver wants `Authorization: Bearer …`. Set `MONITORING_LEVEL=warn` to also forward warnings, such as CSP violations or Stripe sessions that couldn't be closed. Alerts are sent after the response, so they aren't cut off on serverless.
3. Recommended alert rules:

   | Signal                                         | Where                            | Severity |
   | ---------------------------------------------- | -------------------------------- | -------- |
   | `/api/health` failing 2+ checks in a row       | Uptime monitor                   | Page     |
   | Any `[webhook] … failed` or `[payments]` error | Monitoring webhook               | Page     |
   | Errors > 5 in 5 minutes                        | Monitoring webhook               | Page     |
   | Cron job not 200 for 15 minutes                | Vercel cron logs / log drain     | High     |
   | Stripe/PayPal "webhook endpoint failing" email | Provider (account owner email)   | High     |
   | Resend bounce rate > 4% or any complaint       | Resend dashboard                 | Medium   |
   | Late payment / reversal flagged on an order    | Admin → Dashboard (daily review) | Medium   |

4. Test it: make a request that's sure to fail, or trigger a test event if the receiver supports one, and confirm the alert arrives.

## 14. Rollback

**Code.**

- **Vercel → Deployments** → pick the last good production deployment → **Instant Rollback**, or run `vercel rollback`.
- This restores the previous build immediately, with no rebuild.
- After a rollback, Vercel stops auto-promoting new production deployments until you **Promote** one again. Ship the fix, then promote it.

**Environment variables.**

- Deployments keep the values they were built with.
- If a bad variable change caused the incident: fix the value, then redeploy or promote.
- Rolling back to an older build also brings back its build-time `NEXT_PUBLIC_*` values.

**Database.**

- Migrations are **not** rolled back automatically. Because they're backward compatible ([§4](#4-production-prisma-migration-workflow)), the older code runs on the newer schema.
- If a migration itself damaged data:
  1. Stop writes (Deployment Protection).
  2. Restore to a point before it ([§5](#5-backups-and-restore)).
  3. Repoint `DATABASE_URL` and `DIRECT_URL`.
  4. Deploy the matching code.
  5. Reconcile payments from Stripe and PayPal.
- To undo a schema change on purpose, write a **new** forward migration. Never delete applied migration folders.

**Payments.**

- If live payments misbehave, switch the affected provider off in **Admin → Settings → Payments**. Checkout then offers only the other one, or says payments are unavailable before holding stock.
- Don't swap live keys back to test keys in production. The guard refuses that unless `ALLOW_TEST_PAYMENTS=1`.

**After any rollback**, run the smoke tests in [uat-plan.md](uat-plan.md#smoke-test-after-every-deploy).

## 15. Launch content

A new production database is empty, and the demo seed is for development only. Before opening the store:

- Create the products, variants, stock and images.
- Create the **T-Shirts** and **Hoodies** collections. The default header and footer link to `/collections/t-shirts` and `/collections/hoodies`.
- Create and publish content pages. The default footer links to:
  - `about`, `contact`, `faq`, `size-guide`, `shipping`, `returns`;
  - `privacy` and `terms`. These need your business's own legal text.

  Alternatively, change the links in **Admin → Content → Navigation** and **Footer**.

- In **Admin → Settings**, set the store name, support email, currency, shipping rates and countries, tax, reservation window, and payment methods.
- Configure the homepage sections in **Admin → Content → Homepage**, plus **Announcements** and **Discounts**.
- Finally, click every header and footer link on the live site. None should 404.
