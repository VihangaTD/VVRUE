# Production deployment checklist

Work top to bottom and tick each box. The details for every step are in [deployment.md](deployment.md). Anything marked **(you)** needs an account, a credential or a business decision, so nothing in the repository does it automatically.

## A. Before the first deploy

**Code and tests**

- [ ] `main` is green in CI (`.github/workflows/ci.yml`): format, lint, typecheck, unit, integration, e2e.
- [ ] Locally:

  ```bash
  pnpm typecheck && pnpm lint && pnpm test && pnpm test:integration && pnpm test:e2e && pnpm build
  ```

**Accounts and hosting**

- [ ] **(you)** Vercel team on the **Pro** plan. Hobby blocks the 5-minute cron and commercial use.
- [ ] **(you)** Managed PostgreSQL created, with PITR on (7+ days) and the region matching Vercel's function region.
- [ ] **(you)** A separate database or branch for **Preview** deployments.
- [ ] **(you)** Repository imported in Vercel, with the function region set next to the database.

**Production environment variables** (Vercel → Settings → Environment Variables → Production; secrets marked Sensitive)

- [ ] `DATABASE_URL` (pooled, `sslmode=require`) and `DIRECT_URL` (direct).
- [ ] `NEXT_PUBLIC_SITE_URL=https://<your domain>` (no trailing slash).
- [ ] `AUTH_SECRET`, `ADMIN_EMAIL` and `ADMIN_PASSWORD_HASH`, generated locally with `pnpm admin:hash-password --with-secret`. Paste the raw hash with no `\$`.
- [ ] `CRON_SECRET` (32+ chars) and `REVIEW_TOKEN_SECRET` (32+ chars).
- [ ] Stripe: `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY` and `STRIPE_WEBHOOK_SECRET`. Use test keys plus `ALLOW_TEST_PAYMENTS=1` until go-live (section C).
- [ ] PayPal: `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID` and `PAYPAL_ENVIRONMENT`. Keep `sandbox` plus `ALLOW_TEST_PAYMENTS=1` until go-live.
- [ ] Resend: `RESEND_API_KEY`, `EMAIL_FROM` (verified domain), `RESEND_WEBHOOK_SECRET` and `ADMIN_NOTIFICATION_EMAIL`.
- [ ] Cloudinary (production cloud): `CLOUDINARY_CLOUD_NAME`, `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET`.
- [ ] `MONITORING_WEBHOOK_URL` (+ `MONITORING_WEBHOOK_TOKEN`).
- [ ] **Not set:**
  - `EMAIL_TEST_RECIPIENT`
  - `STRIPE_API_BASE_URL`, `PAYPAL_API_BASE_URL`, `CLOUDINARY_API_BASE_URL`, `RESEND_BASE_URL`
  - `SKIP_ENV_VALIDATION`
  - `ALLOW_DEMO_SEED`
- [ ] Check the values:

  ```bash
  vercel env pull .env.production.local --environment=production
  pnpm check:production-env .env.production.local
  ```

  It should report no errors. Then delete the file.

**Brand (VVRUE)**

- [ ] **(you)** Official logo files added to `public/brand/` and registered in `lib/brand.ts` → `BRAND_LOGOS` (see `public/brand/README.md`).
- [ ] `EMAIL_FROM` uses the display name `VVRUE <orders@…>`. `STORE_NAME`, if set, is `VVRUE`.
- [ ] **(you)** Stripe: Settings → Business → Public details (business name, statement descriptor) and Settings → Branding (icon, logo, colours) show VVRUE.
- [ ] **(you)** PayPal: business display name and checkout logo show VVRUE. The site sends the store name as `brand_name` on each order.
- [ ] Moving an existing database: run `pnpm brand:migrate` (dry run), review, then `pnpm brand:migrate --apply`.

**Providers and DNS**

- [ ] **(you)** Resend: domain added, SPF, DKIM, MX and DMARC records created, status **Verified**, webhook added.
- [ ] **(you)** Cloudinary: unsigned upload presets removed, fetched-URL delivery restricted, backups on if available.
- [ ] **(you)** Stripe: a test-mode webhook endpoint at `https://<domain>/api/webhooks/stripe` with the 7 events, API version `2026-09-30.endive`.
- [ ] **(you)** PayPal: a sandbox webhook at `https://<domain>/api/webhooks/paypal` with the 8 events.
- [ ] **(you)** Domain added in Vercel, DNS records created, certificate issued, www and apex redirect chosen.

**Backups and monitoring**

- [ ] Restore drill done once: `pg_restore` into a scratch database, `prisma migrate status` up to date.
- [ ] Daily `pg_dump` job scheduled to encrypted storage.
- [ ] Uptime monitor on `/api/health` and `/`. Alert rules from deployment.md §13 created, and a test alert received.

## B. First deploy (test-mode soft launch)

- [ ] Deploy `main` to Production.
  - The build log shows `prisma migrate deploy`: "All migrations have been successfully applied".
  - The build passes the production guard.
- [ ] `https://<domain>/api/health` returns `200 {"status":"ok"}`.
- [ ] Vercel → Cron Jobs: `/api/cron/release-expired` shows runs returning 200.
- [ ] Sign in at `/admin/login`. Admin → Notifications is all green; send a test email. Admin → Settings → Payments shows both providers available.
- [ ] Launch content (deployment.md §15):
  - [ ] products, stock and images;
  - [ ] T-Shirts and Hoodies collections;
  - [ ] pages: about, contact, faq, size-guide, shipping, returns, privacy and terms. Privacy and terms are your own legal text.
  - [ ] settings: store, shipping, tax, reservation window, payments, and **Demo store** unticked;
  - [ ] homepage sections and navigation.
- [ ] Run the full [UAT plan](uat-plan.md) with Stripe test cards and the PayPal sandbox.
- [ ] Every header and footer link opens a real page (no 404s).

## C. Go live (manual, deliberate)

Only when the business is ready to take real money:

- [ ] **(you)** Stripe:
  - account activated;
  - live keys entered (`sk_live_…`, `pk_live_…`);
  - **live** webhook endpoint created, its `whsec_…` entered;
  - Apple Pay / Google Pay domain registered (Settings → Payment method domains).
- [ ] **(you)** PayPal:
  - live REST app credentials and live webhook id entered;
  - `PAYPAL_ENVIRONMENT=live` entered by hand.
- [ ] **(you)** `ALLOW_TEST_PAYMENTS` removed.
- [ ] `pnpm check:production-env` (after `vercel env pull`) reports Stripe live, PayPal live and no errors.
- [ ] Redeploy, then confirm:
  - [ ] one real card order paid and refunded;
  - [ ] one real PayPal order paid and refunded;
  - [ ] webhook deliveries show 200 / success in both dashboards;
  - [ ] confirmation and refund emails received.
- [ ] Sitemap submitted in Google Search Console.
- [ ] Old test-mode orders cancelled or archived. Stock levels checked.

## D. Every later deploy

- [ ] CI green. Any migrations are backward compatible (expand, then contract).
- [ ] For risky migrations: PITR timestamp noted or a backup taken first.
- [ ] After promoting, run the smoke test in [uat-plan.md](uat-plan.md#smoke-test-after-every-deploy).
- [ ] Watch errors and alerts for 30 minutes. If anything is wrong, use Instant Rollback (deployment.md §14).
