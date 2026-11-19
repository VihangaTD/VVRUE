# vv-store

E-commerce platform for **VVRUE**, a vintage streetwear label that makes oversized tees and hoodies. It is a single full-stack Next.js app with a public storefront and a protected admin dashboard. There is no separate backend service.

## Stack

| Concern         | Choice                                                                                |
| --------------- | ------------------------------------------------------------------------------------- |
| Framework       | Next.js 16 (App Router, Turbopack, Cache Components), React 19, TypeScript 6 (strict) |
| Styling         | Tailwind CSS 4, shadcn/ui (Radix primitives), Lucide icons                            |
| Motion          | Motion for React (`motion/react`) with reduced-motion support                         |
| Data            | PostgreSQL 18, Prisma ORM 7 (`prisma-client` generator + `@prisma/adapter-pg`)        |
| Forms & state   | React Hook Form, Zod 4, Zustand (cart)                                                |
| Admin           | TanStack Table, Recharts (later stages)                                               |
| Integrations    | Stripe (Checkout Sessions + Payment Element), PayPal Orders API, Resend, Cloudinary   |
| Testing         | Vitest + Testing Library (unit/component), Playwright (E2E)                           |
| Package manager | pnpm 10                                                                               |

## Prerequisites

- Node.js **20.19+** (developed on Node 24)
- pnpm **10** (`npm i -g pnpm@10` or `corepack enable pnpm`)
- Docker Desktop, for the local PostgreSQL container. You can use any other PostgreSQL 15+ server instead.

## Getting started

```bash
pnpm install              # also runs `prisma generate`
cp .env.example .env      # then review values
pnpm db:up                # start PostgreSQL on localhost:5434
pnpm db:migrate           # apply migrations
pnpm db:seed              # load DEMO catalog, content, and orders
pnpm dev                  # http://localhost:3000
```

Admin sign-in (once):

```bash
pnpm admin:hash-password --with-secret   # prompts for a password (hidden), prints .env lines
# add ADMIN_EMAIL plus the printed ADMIN_PASSWORD_HASH (and AUTH_SECRET) to .env, restart, open /admin
```

Health check: <http://localhost:3000/api/health> should return `{"status":"ok","database":{"status":"up"}}`.

> The local database is published on host port **5434** (not 5432), so it doesn't clash with other Postgres instances on your machine. Change `docker-compose.yml` and `DATABASE_URL` together if you need a different port.

## Scripts

| Script                                | What it does                                                |
| ------------------------------------- | ----------------------------------------------------------- |
| `pnpm dev`                            | Dev server with Turbopack                                   |
| `pnpm build` / `pnpm start`           | Production build / serve                                    |
| `pnpm typecheck`                      | Generates Next route types, then `tsc --noEmit`             |
| `pnpm lint` / `pnpm lint:fix`         | ESLint (flat config, zero warnings allowed)                 |
| `pnpm format` / `pnpm format:check`   | Prettier + Tailwind class sorting                           |
| `pnpm test` / `pnpm test:watch`       | Vitest unit and component tests                             |
| `pnpm test:coverage`                  | Vitest with V8 coverage                                     |
| `pnpm test:e2e:install`               | One-time Playwright Chromium download                       |
| `pnpm test:e2e`                       | Builds, starts on :3100, runs Playwright (desktop + mobile) |
| `pnpm check`                          | typecheck + lint + unit tests                               |
| `pnpm db:up` / `pnpm db:down`         | Start / stop the local Postgres container                   |
| `pnpm db:migrate`                     | Create and apply a migration (`prisma migrate dev`)         |
| `pnpm db:deploy`                      | Apply migrations in production (`prisma migrate deploy`)    |
| `pnpm db:generate` / `pnpm db:studio` | Regenerate the Prisma client / open Prisma Studio           |
| `pnpm test:integration`               | Vitest integration tests against a real `_test` database    |
| `pnpm admin:hash-password`            | Argon2id hash (and `--with-secret` an AUTH_SECRET) locally  |
| `pnpm check:production-env [file]`    | Checks a production env file against the production guard   |
| `pnpm vercel-build`                   | Vercel's build: `prisma migrate deploy && next build`       |

## Environment variables

Every variable is validated at startup by [`lib/env.ts`](lib/env.ts) (`@t3-oss/env-nextjs` + Zod). Only `NEXT_PUBLIC_*` values reach the browser, and reading a server variable from client code throws.

| Variable                                                                              | Required              | Notes                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                                        | Yes                   | PostgreSQL connection string                                                                                                                                                                                            |
| `NEXT_PUBLIC_SITE_URL`                                                                | Yes (has default)     | Canonical origin for metadata, sitemap, OG                                                                                                                                                                              |
| `NEXT_PUBLIC_DEFAULT_CURRENCY`                                                        | Yes (USD)             | ISO 4217 store currency                                                                                                                                                                                                 |
| `AUTH_SECRET`                                                                         | Admin sign-in         | ≥32 chars. Encrypts session cookies and keys credential fingerprints. `openssl rand -base64 32`                                                                                                                         |
| `ADMIN_EMAIL`                                                                         | Admin sign-in         | The admin account's email                                                                                                                                                                                               |
| `ADMIN_PASSWORD_HASH`                                                                 | Admin sign-in         | Argon2id hash from `pnpm admin:hash-password`. In `.env` files escape each `$` as `\$` (the script prints that line)                                                                                                    |
| `ADMIN_SESSION_VERSION`                                                               | Optional              | Change to any new value to sign out every admin session                                                                                                                                                                 |
| `CRON_SECRET`                                                                         | Production            | ≥16 chars. Bearer token for `/api/cron/release-expired`                                                                                                                                                                 |
| `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET`                | Card payments         | All three are needed for the Card option. The publishable key is read at runtime and handed to Stripe.js; the others never leave the server                                                                             |
| `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID`, `PAYPAL_ENVIRONMENT` | PayPal                | All three keys are needed for the PayPal option. `PAYPAL_ENVIRONMENT=sandbox` (default) or `live` selects both the REST API and the SDK environment. The client id is public and handed to the PayPal JS SDK at runtime |
| `RESEND_API_KEY`, `EMAIL_FROM`                                                        | Transactional email   | Server only. `EMAIL_FROM` must be on a domain verified in Resend (`Name <orders@your-domain.com>`)                                                                                                                      |
| `ADMIN_NOTIFICATION_EMAIL`                                                            | Store notifications   | New-order and contact-form emails (falls back to Settings → Store → Notification email)                                                                                                                                 |
| `STORE_NAME`                                                                          | Emails                | Brand name in emails (falls back to Settings → Store name)                                                                                                                                                              |
| `EMAIL_TEST_RECIPIENT`                                                                | Development/test only | Redirects every email to this address (original shown in the subject). Never set in production                                                                                                                          |
| `RESEND_WEBHOOK_SECRET`                                                               | Optional              | Verifies `POST /api/webhooks/resend` (delivered/bounced/complained status)                                                                                                                                              |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`                | Media uploads         | Server-only; the secret signs uploads and never reaches the browser. `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` (same value) lets storefront images use Cloudinary's loader                                                    |
| `CLOUDINARY_UPLOAD_FOLDER`                                                            | Optional              | Root folder in your Cloudinary account (default `vv`, the folder from before the rebrand; existing uploads live there)                                                                                                  |
| `SKIP_ENV_VALIDATION`                                                                 | CI only               | `1` skips validation; never set in production                                                                                                                                                                           |

Integration keys are optional until their stage ships. Integrations call `requireServerEnv("KEY")` when they run, so a missing key throws a clear error and never fails silently.

## Project structure

```
app/
  (store)/            Public storefront route group (header/footer layout)
  (admin)/admin/      /admin/login (public) and (panel)/ (protected shell, dashboard)
  api/                Route Handlers (health, cron, Stripe/PayPal webhooks, admin APIs)
  layout.tsx          Root html/body, fonts, metadata, MotionProvider, Toaster
  globals.css         Design tokens (brand palette + semantic tokens), base styles
components/
  ui/                 shadcn/ui primitives (customised to the VVRUE design language)
  store/              Storefront components (header, footer, mobile nav)
  admin/              Admin shell components
  shared/             Cross-cutting UI (Container, Logo, EmptyState, ErrorState, Price, StatusBadge, NavLink)
  animations/         MotionProvider, Reveal, Marquee
lib/
  env.ts              Validated environment
  site-config.ts      Static brand config (merch data lives in the DB)
  format/             Money, date, order-status, and text helpers
  validations/        Shared Zod schemas
  action-result.ts    Typed Server Action result helpers
  auth/               Admin auth: password hashing, session cookie, guards, adminAction/adminRoute
  db/                 Prisma client singleton + health check
  payments/ email/ cloudinary/ services/   Filled in by later stages
  generated/prisma/   Generated Prisma client (git-ignored)
prisma/               schema.prisma and migrations
tests/
  unit/               Vitest specs
  e2e/                Playwright specs
```

## Database

Full model reference, relationships (ER diagrams), integrity rules, and the order lifecycle are documented in [docs/database.md](docs/database.md).

- 36 models across the catalog, checkout, promotions, content, and operations domains.
- Money is integer minor units. CHECK constraints in the migration enforce non-negative and consistent totals.
- Typed services in `lib/services/` hold all data access. They're transactional, idempotent where it matters, and covered by `pnpm test:integration`.
- The demo seed creates fictional products and orders, clearly marked: `DEMO-` SKUs, `demo` tags, "DEMO" image labels, `@example.com` emails.

## Storefront

| Route                                              | Purpose                                                                                                                                                    |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                                                | Homepage built from `HomepageSection` rows (order, schedule, settings all in the DB)                                                                       |
| `/shop`, `/new-arrivals`, `/best-sellers`, `/sale` | Catalog listings with filters, sort, and load more                                                                                                         |
| `/collections`, `/collections/[slug]`              | Index, plus collection **or** category pages (`/collections/t-shirts`, `/collections/hoodies`)                                                             |
| `/search`                                          | Full-text results with filters and relevance sort; the header overlay offers live suggestions                                                              |
| `/products/[slug]`                                 | Product page: gallery + lightbox, colour/size selection (`?color=&size=`), live SKU/price/stock, add to bag, size guide, reviews, related, recently viewed |
| `/wishlist`                                        | Products saved on this device                                                                                                                              |
| `/pages/[slug]`                                    | CMS Markdown pages (FAQ, shipping, returns, size guide, privacy, terms…)                                                                                   |
| `/newsletter/confirm`, `/newsletter/unsubscribe`   | Double opt-in endpoints (explicit button, safe from link scanners)                                                                                         |
| `/cart`                                            | Bag page: quantities, removal, discount codes, free-shipping progress, estimated shipping/tax/total                                                        |
| `/checkout`                                        | Custom checkout (focused layout): contact, delivery, shipping, billing, then card (Stripe Payment Element) or PayPal on the same page; live server quote   |
| `/orders/[token]`                                  | Private order page (unguessable token, noindex, no-referrer). Shows the hold countdown while awaiting payment                                              |

Old URLs (`/new`, `/shop/[category]`) redirect permanently.

- **Catalog engine:**
  - **Data:** `lib/storefront/catalog-search.ts` loads lightweight priced rows per scope from PostgreSQL. Search uses a weighted `tsvector` with prefix matching and `ts_rank_cd`, plus a colour/category/collection fallback.
  - **Logic:** `lib/catalog/engine.ts` filters, facets, and sorts them. Filters are category, collection, size, colour, effective price, availability, fit, and material. Sorts are featured, newest, price low/high, best selling, alphabetical, and relevance.
  - **Semantics:** price filtering and sorting use the effective price (variant overrides + active campaigns). Facet counts ignore their own selection, so multi-select works. Size, colour, and in-stock filters must all match the same variant.
  - **URL state:** `lib/catalog/query.ts` parses and serialises URL state into canonical, shareable URLs.
  - **Scale:** suited to a catalog of a few thousand products; beyond that, move facets to a search index or materialized view.
- **Product page:**
  - **Selection:** the page renders from cached product data. Every colour + size choice is then re-resolved against the database by `resolveVariantAction` (`getLiveVariant`): SKU, effective price including active campaigns, and purchasable stock (`stock − reservedStock`). Exposed stock is capped at `checkout.maxQuantityPerLine`.
  - **Invalid selections:** unknown `?color=` falls back to the first in-stock colour; unknown sizes are ignored. Sold-out and not-made sizes are disabled. Archived or unpublished products resolve to "unavailable" and return a real 404.
  - **UI:** `components/product/*`: gallery (thumbnails, crossfade, hover zoom; swipe carousel with indicators on phones), lightbox (keys, swipe, 2× zoom), pickers on native radios, size guide drawer (cm/in), and a mobile add bar that slides in with a transform only and hides at the end of the page.
- **Bag:**
  - **Storage:** an httpOnly `vv_cart` cookie holds an opaque token; the cart itself lives in PostgreSQL.
  - **Actions:** `lib/actions/cart.ts` validates input and re-checks availability and price on every change, returning a snapshot priced by the same quote engine checkout uses (`lib/cart/snapshot.ts`).
  - **Problem lines:** lines that become unavailable or short on stock are flagged in the drawer, never silently dropped.
  - **Checkout:** the drawer and `/cart` link to `/checkout` when every line can be bought.
- **Checkout security:**
  - **Pricing:** the browser never sends an amount. The checkout form only submits contact details, addresses, the shipping method, and the provider (`startCheckoutSchema` strips anything else). The live summary comes from `getCheckoutQuoteAction`, the same `buildQuote` that order creation runs.
  - **Order creation:** `createOrderFromCart` runs in one transaction. It re-prices every line from the database, re-checks stock, re-validates and claims the discount, and applies the destination's shipping methods and tax rate. It then creates a `PENDING` / `UNPAID` order with snapshots and conditionally increments `reservedStock`, which can never oversell. All of this happens before any payment provider is contacted.
  - **Idempotency:** the form generates one attempt id per submission and reuses it on retries. The server stores `sha256(cartToken:attemptId)` as `Order.idempotencyKey`, so a double click or network retry returns the same order. An attempt that has ended (expired or cancelled) can't be replayed; the next submit starts a new attempt and supersedes the old one.
  - **Payments:** none are taken in this stage. The order page says plainly that online payment isn't switched on yet, and its Pay button is disabled.
- **Stock holds and expiry:**
  - **Hold window:** a pending order holds stock for `checkout.reservationMinutes` (30 in the demo). The shopper's own hold counts as available in their bag, so it isn't flagged by itself.
  - **Release:** `releaseExpiredCheckouts` cancels expired pending orders, marks their holds `EXPIRED`, decrements `reservedStock`, and returns claimed discount uses. It also expires cart-level holds and marks idle carts `ABANDONED`.
  - **Triggers:** schedule `GET /api/cron/release-expired` every 5 minutes with `Authorization: Bearer $CRON_SECRET` (Vercel Cron sends this header automatically). Checkout, add-to-bag, and order-page traffic also run a throttled sweep (at most once a minute per server) as a fallback.
  - **Manual cancel:** "Cancel and edit bag" on the order page releases stock immediately. Only the browser whose cart started the order can use it.
- **Shipping and tax rules** (SiteSetting, validated by `lib/validations/settings.ts`):
  - **Shipping:** `shipping.methods[].countries` limits a method to destinations; `allowedCountries` lists where you ship.
  - **Tax:** `tax.rates` overrides the default rate by country or country + region; a region rule beats a country rule.
  - **Payments:** `payments.providers` lists the providers offered at checkout.
  - **Applying demo values:** `pnpm demo:sync-content` re-applies the demo values (US domestic methods, international for CA/GB/AU, demo NY/OR/CA/GB/AU tax rates).
- **Recently viewed:** device-local ids (persisted Zustand); cards are fetched fresh from the server.
- **Best selling:** `Product.unitsSold` is maintained by the order services (incremented on payment, reversed on cancellation of a paid order).
- **Wishlist:** device-local for guests (persisted Zustand, up to 100 products). Product data, prices, and stock are always fetched fresh from the server. Saved products that were deleted or unpublished are dropped from the list with a notice. **Move to bag** picks a size/colour (sold-out ones are disabled), adds it to the bag, and removes it from the wishlist.
- **Homepage CMS:** one component per section type: HERO, MARQUEE, FEATURED_PRODUCTS (sources: `newest`, `new-arrivals`, `featured`, `best-sellers`, `sale`, `collection`), CATEGORY_GRID, COLLECTION_SPOTLIGHT, EDITORIAL (`statement` layout for the brand philosophy), REVIEWS, NEWSLETTER, BANNER. Settings are validated per type in `lib/validations/content.ts`. Empty product sections and empty reviews are hidden, so the homepage never shows invented content.
- **Best sellers:** ranked by units sold in paid orders over a configurable window. If there isn't enough sales data, the list is topped up by a configurable fallback (merchant flag, featured, or newest).
- **Media:** `MediaImage` / `ArtDirectedImage` use Cloudinary's `f_auto,q_auto,w_*` delivery automatically for `res.cloudinary.com` URLs, and Next's optimizer otherwise. The hero supports separate mobile crops and Cloudinary video, with pause control and reduced-motion handling.
- **Real 404s:** `proxy.ts` checks product, category, collection, and page slugs against a 30-second in-memory registry before the partially prerendered shell streams. If the database is unreachable it fails open.
- **Newsletter email:** sending requires `RESEND_API_KEY` + `EMAIL_FROM`. Without them:
  - in development, the confirmation link is printed to the server console;
  - in production, signup returns an honest error and the attempt is logged in `EmailEvent`.

## Admin authentication

- **Routes:** `/admin/login` is public. Everything else under `/admin/**` and `/api/admin/**` requires a session, and `/admin` redirects to `/admin/dashboard`. There is no registration: the single admin account comes from `ADMIN_EMAIL` + `ADMIN_PASSWORD_HASH`.
- **Passwords:** Argon2id (`@node-rs/argon2`, 64 MiB / 3 passes / 4 lanes). Credentials are verified only in the `loginAction` Server Action.
  - The verification always runs, so timing doesn't reveal whether the email matched.
  - Every failure gets the same message: "Incorrect email or password."
  - `pnpm admin:hash-password` reads the password without echo, enforces a 12+ character policy, and prints a `$`-escaped `.env` line plus the raw value for hosting dashboards. Next's `.env` loader expands `$`, even inside quotes; env validation detects a mangled hash and says how to fix it.
- **Sessions** (database-backed, so they can be revoked):
  - The cookie is an iron-session seal (encrypted and authenticated with `AUTH_SECRET`) around a random token. Only the token's SHA-256 is stored in `AdminSession`.
  - Cookie attributes: `HttpOnly`, `SameSite=Strict`, path `/`, and in production `Secure` with the `__Host-` prefix.
  - Sessions end after 2 hours idle or 12 hours absolute. Signing out revokes the session row and clears the cookie, and the dashboard can sign out all other sessions.
- **Rotation:** each session stores an HMAC fingerprint of email + password hash + `ADMIN_SESSION_VERSION`, keyed by `AUTH_SECRET`. Changing any of them ends every session on its next request (audited as `auth.session_invalidated`).
- **Rate limiting:** failed sign-ins are counted in Postgres (`RateLimitBucket`, shared by all instances):
  - 5 per submitted email and 20 per IP, per 15 minutes;
  - checked before any hashing, keyed by the submitted email whether or not it exists, so a lockout reveals nothing;
  - a successful sign-in clears both buckets.

  The IP comes from the first `X-Forwarded-For` entry, so deploy behind a proxy that sets it (Vercel and Nginx do).

- **CSRF:**
  - Sign-in, sign-out, and all admin mutations are Server Actions: POST-only, with Next.js checking Origin against Host.
  - Admin Route Handlers check the Origin explicitly for non-GET methods (`adminRoute`).
  - The session cookie is `SameSite=Strict`, and sign-out is a POST form, never a link.
- **Authorization layers:**
  1. `proxy.ts` redirects or returns 401 when there's no valid seal (no database call).
  2. `requireAdminPage()` / `requireAdmin()` re-validate the session, expiry, rotation, and role in the panel layout, every page, every data loader, every Server Action (`adminAction`), and every Route Handler (`adminRoute`). Admin reads opt out of prerendering (`connection()`), so revocation applies immediately.
- **Audit log** (`AdminAuditLog`, secrets redacted):
  - events: `auth.login`, `auth.login_failed` (records whether the email matched, never the attempt), `auth.login_blocked`, `auth.logout`, `auth.sessions_revoked`, `auth.session_invalidated`;
  - `adminAction` gives every admin mutation an `audit()` helper bound to the admin, IP, and user agent;
  - the dashboard shows active sessions and recent security events.
- **Housekeeping:** `/api/cron/release-expired` also deletes expired admin sessions and spent rate-limit windows, and delivers queued outbox events.

## Admin dashboard and media library

- **Shell:**
  - shadcn/ui Sidebar that collapses to icons (state kept in the `sidebar_state` cookie; Ctrl/⌘+B toggles) and becomes a drawer below `md`;
  - top bar with breadcrumb title, ⌘K command palette (sections, products by name/SKU, media by alt/file name), and an account menu (Account & security, sign out).
- **Sections:** the sidebar lists all 14 sections in brief order.
  - Real data now: Dashboard, Products, Collections, Inventory, Discounts, Content, Media Library, Settings, Audit Logs, and Account & security.
  - Coming later: the rest are marked "Soon" and show an honest "Not built yet" page with no sample data.
- **Shared building blocks** (`components/admin/`): `DataTable` (TanStack Table v9; a table from `md`, stacked cards on phones), URL `AdminPagination`, `ConfirmDialog` (async, pending state), `KpiCard`, `ModulePending`, plus Sonner notifications.
- **Dashboard** (`lib/admin/dashboard.ts`, all live queries):
  - **Sales figures:** paid revenue (net of refunds, with refunds shown), paid orders, average order value, and units sold for 7d / 30d / 90d / 12m, each compared with the previous equal-length window.
  - **Right-now figures:** low-stock variants (available ≤ threshold, published products) and pending fulfilment (paid, unshipped).
  - **Chart and tables:** a sales chart per UTC day/month with real zero days, recent orders, and low-stock rows.
  - **Empty states:** an empty database shows empty states, never sample figures. Demo mode adds a note that the figures come from seeded demo orders.
- **Media library** (`/admin/media`):
  1. The browser asks `createUploadTicketsAction` for one signed ticket per file. The signature covers a server-generated public ID inside `CLOUDINARY_UPLOAD_FOLDER`, the allowed formats, `overwrite=false`, and a timestamp.
  2. The file goes straight from the browser to Cloudinary (XHR with progress, 3 at a time).
  3. `registerUploadAction` confirms the asset with the Cloudinary Admin API, enforces the rules on what Cloudinary actually stored, deletes anything that breaks them, and saves the public ID and metadata (format, bytes, dimensions, duration, version, folder, original name, uploader) in `MediaAsset`.

  Organisation and lifecycle:
  - **Rules:** images (JPG, PNG, WebP, AVIF, GIF) up to 15 MB and video (MP4, WebM, MOV) up to 100 MB, checked in the browser and again on the server.
  - **Organising:** folders (up to 3 levels), alt text, search, and type/folder filters.
  - **Details panel:** shows where each file is used.
  - **Archive:** hides a file from the library and pickers but keeps it working where it's used; restore at any time.
  - **Delete:** only for unused files. The row is locked, references are re-counted, and the record is deleted in one transaction. Cloudinary deletion happens afterwards, so the worst case is an orphaned Cloudinary file, never a broken image.

- **Every admin entry point** uses `adminAction` / `adminRoute` / `requireAdminPage` (enforced by `tests/unit/admin-guard-coverage.test.ts`), and changes are audited (`media.*`, `product.*`, `inventory.*`, `collection.*`).
- **Testing uploads without Cloudinary:** `tests/e2e/mock-cloudinary.mjs` verifies upload and destroy signatures like the real API. Playwright starts it automatically.

## Products, inventory, and collections

- **Products** (`/admin/products`):
  - **Finding products:** status tabs (Active, Published, Drafts, Archived) with counts, search by name, slug or SKU, filters for category, collection and low/sold-out stock, and sorting.
  - **Row actions:** edit, preview (the real product page, including drafts, with buying disabled), view on store, duplicate (a draft with `-COPY` SKUs and no stock), publish/unpublish, archive/restore, and delete permanently.
  - **Bulk actions:** publish, unpublish, archive, restore (archived rows only), feature, and unfeature. Products with no active variant are skipped when publishing, and the notification names them.
- **Product editor** (`/admin/products/new`, `/admin/products/[id]/edit`): one React Hook Form + Zod form, validated in the browser and again on the server with the same schema (`lib/validations/product.ts`).
  - **Content:** name, slug (follows the name until edited), short and long description, category, collections, tags, fabric, weight, fit, wash/finish, washing instructions, size guide, SEO title and description with a search preview, featured / new-arrival / best-seller flags, and status.
  - **Variants:** generate colour × size combinations with swatches and suggested SKUs (`VV-TS-BLK-M` style), or add rows one at a time. Each row has its own SKU, stock, low-stock threshold, optional price and compare-at override, and active flag.
  - **Images:** front/back/detail/lifestyle shots from the media library, ordered by drag or arrows, each with a colourway and required alt text. The first image is the main image.
  - **Saving:** one transaction. Slug and SKU conflicts come back on the exact field. Stock edits are written to the inventory history as corrections, and can't go below units held by open checkouts. The storefront cache tags are refreshed straight away.
- **Sale scheduling:** a sale price with a start and optional end is stored as a product-specific promotion campaign (`product-sale-<productId>`, fixed amount off), so the existing pricing engine applies it everywhere: cards, the product page, cart and checkout. Variant price differences are kept. Checkout and the live variant price are exact to the second. Listing pages are cached and pick up a scheduled start or end within the cache lifetime (a few minutes).
- **Removing products safely:**
  - **Archive** hides a product from the store, search and collections. Order lines keep their snapshots (name, SKU, colour, size, price), and the product can be restored as a draft.
  - **Variants:** removing a variant that has sold or has stock history deactivates it instead of deleting it. Re-adding the same colour and size reactivates it.
  - **Delete permanently:** only for products that aren't published and have never been ordered or reviewed.
- **Inventory** (`/admin/inventory`):
  - **Stock levels:** every variant with on hand, held by open checkouts, available, and an editable low-stock threshold. Filter by low, sold out or healthy.
  - **Adjustments:** add, remove or set a count, with a reason (restock, return, damage, correction). A note is required for damage and corrections. Stock can never go below zero or below held units; this is checked with the row locked.
  - **History:** a ledger of every change, including sales and cancellations from orders, returns from refunds, initial stock, and editor and import changes. It shows the order number or admin for each entry.
  - **CSV export:** `GET /api/admin/inventory/export` (admin only, audited) downloads `sku,product,color,size,product_status,variant_active,stock,reserved,available,low_stock_threshold`. Cells that look like spreadsheet formulas are prefixed with `'`.
  - **CSV import:**
    - **Columns:** `sku`, plus `stock` (absolute count) or `adjust` (e.g. `5`, `-2`), and/or `low_stock_threshold`. Other columns are ignored, so an export works as a template.
    - **Limits:** up to 1 MB and 5,000 rows.
    - **Preview:** lists every change and error (unknown or duplicate SKU, bad numbers, going below zero or held stock). Nothing is written until every row is valid.
    - **Apply:** re-checks every row with the variants locked and writes everything in one transaction, so a file that became invalid since the preview is rejected as a whole.
- **Collections** (`/admin/collections`): create, edit (name, slug, description, hero image, visibility, featured, SEO), reorder, and delete. A collection used by a homepage section can't be deleted. Products join collections from the product editor.

## Content, discounts, and settings

- **Draft → preview → publish** (`/admin/content`):
  - **Documents:** the homepage, navigation, announcement bar, and footer copy are typed documents (`lib/validations/cms.ts`). Each is validated on save and again on publish.
  - **Drafts** are stored in `ContentDocument.draft`. The live store keeps reading the published tables (`HomepageSection`, `NavigationItem`, `Banner`, or `ContentDocument.published` for footer copy) until you publish.
  - **Preview** turns on Next.js Draft Mode for the admin's browser only (`/api/admin/preview`, admin-only). The real storefront then renders the drafts, with a "Previewing unpublished changes · Exit preview" bar.
  - **Publishing** checks references (media still active, collections and products still exist), applies the draft in one transaction, and keeps a numbered revision. History can load any earlier version back into the draft; the state before the first publish is kept as version 1.
  - **Conflicts:** saving or publishing is refused when someone else changed the draft since you loaded it, so no one publishes edits they haven't seen.
- **Homepage sections:** hero (headline, subtitle, two buttons, desktop and mobile image or video, alignment, overlay), marquee, products (hand-picked in order, or newest / new arrivals / featured / best sellers / on sale / a collection), collection spotlight, collection grid, category grid, brand story (editorial with principles), banner, newsletter (heading, pitch, labels, button, small print), and reviews. Every section can be hidden, reordered, or scheduled.
- **Navigation:** header items with one level of submenus, plus the Shop, Help, and Company footer columns. Links must be internal paths, `https://` links, or `mailto:`. Footer social links come from Settings; mega-menu collection tiles come from collections marked Featured.
- **Pages** (`/admin/content/pages`): About, Contact, FAQs, Shipping, Returns, Privacy, Terms, and Size guide (created from templates if missing), plus your own pages.
  - **Blocks:** Markdown text, FAQ (accessible disclosure list), contact details (support email and socials from Settings), and size guides (measurement tables).
  - **Workflow:** edits stay in the page's draft until published; previews work for unpublished pages too.
  - **Deleting:** standard pages can only be unpublished, not deleted.
- **Discounts** (`/admin/discounts`, owners and admins):
  - **Codes:** percentage (with an optional maximum), fixed amount, or free shipping, applied to the whole order, specific products, or collections. Options: minimum spend, total and per-email usage limits, start and end dates, enabled flag, "exclude items already on sale", and first order only.
  - **Automatic sales:** percentage or fixed amount off each item, for every product, chosen products, or collections, with dates and a priority. Collection and store-wide sales keep their product links in sync automatically (`syncProductCampaigns` runs on every product save), so products added to a collection later join the sale.
  - **Stacking rules** are listed on the Discounts page (`STACKING_RULES`) and enforced in `lib/pricing`:
    - one automatic sale per item (highest priority, then lowest price);
    - one code per order;
    - codes stack on sale prices unless sale items are excluded;
    - the minimum spend is checked against the whole bag;
    - the maximum caps the code's total.
  - **First-order codes** are re-checked inside the order transaction against the checkout email: any earlier paid order with that email blocks the code. In the bag, before an email is known, they show "confirmed when you place the order".
  - **Display:** cart, drawer, and checkout lines show the pre-code price with the line's share of the code underneath, so lines add up to the subtotal and the discount row. Automatic sales show the original price struck through.
  - **Deleting:** used codes can't be deleted, only disabled. Product-editor sales are listed but edited on their product.
- **Settings** (`/admin/settings`, owners and admins):
  - **General:** name, legal name, description, public contact email, private notification email, social links, logo, favicon, demo notice, and payment badges. Also the currency switch: guarded, refused while unpaid checkouts exist, and prices are relabelled, not converted.
  - **SEO:** title template, default title and description, keywords, and sharing image. These drive the root metadata, the manifest, and `/api/og`, the generated fallback card.
  - **Shipping:** countries, methods and fees, per-method countries, free-shipping threshold, and the free method.
  - **Tax:** on/off, label, default rate, rates by country and region, and whether shipping is taxed.
  - **Payments:** turn Stripe or PayPal on or off. Keys stay in env vars; the page only shows whether they're set.
  - **Inventory:** the default low-stock level for new variants, with an option to apply it to all variants.
  - **Reviews:** accept reviews, auto-publish (otherwise every review is moderated), show reviews on product pages, send invitations after delivery, delay before the invitation, and how long review links stay valid.
  - **Newsletter:** double opt-in (on by default).
  - **Announcements** link to the content editor.
- **Audit:** every change is audited: `content.publish/discard/restore`, `page.*`, `discount.*`, `promotion.*`, `settings.update` (with the changed fields), `settings.currency_change`, and `inventory.threshold_bulk`.

## Reviews, wishlist, and newsletter

### Reviews (verified purchases only)

- **Invitations:** after delivery (and the configured delay), the buyer gets one link per purchased product: `/reviews/write?token=<invitation id>.<HMAC>`. The token is an HMAC-SHA256 over the invitation id and a random nonce with a key derived from `REVIEW_TOKEN_SECRET` (falls back to `AUTH_SECRET`), so the database alone can't produce a valid link and retried emails reuse the same link. Links expire (Settings → Reviews, default 60 days) and work **once**: submitting claims the invitation (`usedAt`) under a row lock in the same transaction that creates the review, so two simultaneous submissions can't both succeed. Rotating an invitation's nonce revokes its link. The page sends `Referrer-Policy: no-referrer`.
- **The review:** 1–5 stars, title, text (control characters stripped, rendered as plain text and never as HTML), optional fit, display name, and up to 3 photos. Name and email come from the order; the review is marked **Verified purchase** and linked to the order and invitation. Reviews wait for moderation unless auto-publish is on.
- **Photos:** each upload is a signed, direct browser upload to Cloudinary (`vv/reviews/…`, JPG/PNG/WebP only, enforced in the signature). The server then checks the real file with Cloudinary's Admin API (type, size ≤ 8 MB) and deletes anything else. Photos appear only with an approved review, moderators can hide any photo, and photos of abandoned forms are deleted by the cron job after a day.
- **No fabricated reviews:** there is no admin "create" or "edit" for reviews. A database trigger rejects any change to a review's rating, title, text, author, email, product, verified flag, or date; moderation can only change status. The old email-based review form (which let anyone claim a buyer's email) is gone.
- **Product page:** average and count over approved reviews only, a star distribution that filters by rating, sorting (newest, oldest, highest, lowest), and pagination (`listProductReviewsAction`, validated input).
- **Admin** (`/admin/reviews`): pending (default), published, hidden, and rejected queues with counts; search by product, reviewer, email, or title; filter by rating and verified status; approve, reject, or hide with an internal reason, restore, bulk approve/reject, and hide or show photos. Every change is audited and refreshes the storefront caches.
- **Abuse limits:** per-IP limits on review submissions (20/hour) and photo uploads (30/hour), on top of unguessable single-use tokens.

### Wishlist

See Storefront → Wishlist above. It stays on the device; no account is needed and nothing is sent to the server except the product ids to look up.

### Newsletter

- **Signup:** email plus a required consent checkbox with the consent statement and a link to the privacy policy. An unticked box never subscribes anyone. Each subscriber stores `consentAt`, `consentVersion` (`lib/validations/newsletter.ts`), and a hash of the signup IP.
- **Double opt-in** (Settings → Newsletter, on by default): the address stays _Awaiting confirmation_ until the emailed link is clicked; old confirmation links can't re-subscribe someone who has since unsubscribed. With it off, a consented signup is subscribed straight away.
- **No duplicates:** one row per (lower-cased) email. Repeat confirmation emails to the same address are throttled (2 minutes), with a per-IP limit of 10 signups an hour and a honeypot field.
- **Unsubscribe:** the link in every email, plus one-click unsubscribe for mail apps (`List-Unsubscribe` + `List-Unsubscribe-Post`, `POST /api/newsletter/unsubscribe?token=…`).
- **Admin** (`/admin/subscribers`): counts by status, search and filter, consent records, **Export CSV** (owners and admins; audited), and **Unsubscribe** for people who ask by email. Staff can't add or re-subscribe anyone.
- **Purchases never subscribe anyone.** The checkout's "Email me about new drops" box only records the customer's preference on their customer record; it doesn't create a newsletter subscription.

## Payments (custom checkout)

Shoppers never leave `/checkout`: there is no redirect to a hosted payment page.

- **Flow:** details (contact, delivery, shipping, billing) → **Continue to payment** creates the pending order and holds stock → the payment step appears on the same page with a themed method picker: **Credit / Debit Card** (Stripe Payment Element) or **PayPal** (the official PayPal button from the PayPal JavaScript SDK v6). Card payments, including 3-D Secure, complete in place; the shopper then lands on their order page. Leaving and coming back to `/checkout` resumes at the payment step while the hold lasts and the bag hasn't changed.
- **Stripe:** Checkout Sessions with `ui_mode: "elements"` (Stripe API `2026-09-30.endive`, `stripe` 23, `@stripe/react-stripe-js/checkout`).
  - The server creates the session from the order it priced: product lines at their sold price, shipping and tax lines, and the code discount as a one-off coupon, so Stripe's total equals the order total. A mismatch is refused, never charged.
  - Fields are Stripe's Payment Element in Stripe's iframe, styled with the Appearance API (`lib/payments/appearance.ts`). There are no card inputs of our own; card data never reaches VVRUE.
  - Instant methods only (cards incl. Apple Pay / Google Pay, Link), so a hold never waits on a multi-day bank transfer.
  - Sessions expire with the hold (Stripe's 30-minute minimum), and sessions of expired, cancelled, or replaced checkouts are closed by the expiry sweep.
- **PayPal:** JavaScript SDK v6 (`@paypal/react-paypal-js/sdk-v6`, `components/checkout/paypal-payment.tsx`) in front, Orders API v2 (`lib/payments/paypal.ts`) behind.
  - `POST /api/payments/paypal/create-order` `{ orderToken }` creates the PayPal order from the database order: full breakdown, `custom_id` = our order id, and the shipping address already entered (`SET_PROVIDED_ADDRESS`, so it isn't asked for again). The body never carries prices.
  - The buyer approves in PayPal's own window: a popup where supported, with the SDK's modal or full-page redirect as fallback (`presentationMode: "auto"`). VVRUE never shows PayPal credential fields.
  - `POST /api/payments/paypal/capture-order` `{ orderToken, orderId }` looks the PayPal order up server-side first: it must belong to this order (`custom_id`), match its amount and currency, and be `APPROVED`. Only then is it captured (idempotency key per PayPal order). A mismatch marks the attempt failed and charges nothing. `onApprove` alone never marks anything paid; repeated calls resolve to the same payment.
  - Both routes require the bag cookie that started the checkout and a same-origin `Origin` header.
  - Redirect fallback: PayPal returns to `/orders/[token]?token=<PayPal order id>`, where the server runs the same verified capture. Cancelling returns to `/checkout?paypal=cancelled`, which reopens the payment step with a notice and the hold intact.
  - A declined funding source asks the buyer to pick another; a pending capture keeps the stock held until PayPal decides. PayPal also checks eligibility in the browser and hides itself (pointing to card) if the merchant account, buyer country, or currency isn't eligible.
- **Confirmation:** webhooks are the source of truth.
  - `POST /api/webhooks/stripe` verifies the `Stripe-Signature` header with `STRIPE_WEBHOOK_SECRET`. Subscribe to `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `payment_intent.payment_failed`, `refund.created`, and `refund.updated`.
  - `POST /api/webhooks/paypal` verifies each delivery with PayPal's verify-webhook-signature API and `PAYPAL_WEBHOOK_ID`. Subscribe to `CHECKOUT.ORDER.APPROVED`, `PAYMENT.CAPTURE.COMPLETED`, `PAYMENT.CAPTURE.PENDING`, `PAYMENT.CAPTURE.DENIED`, `PAYMENT.CAPTURE.DECLINED`, `PAYMENT.CAPTURE.REFUNDED`, `PAYMENT.CAPTURE.REVERSED`, and `CHECKOUT.ORDER.VOIDED`. A reversal (dispute or chargeback) is recorded against the payment and flags the order for attention instead of sending a refund email; a voided PayPal order marks that attempt cancelled.
  - Each event is processed once (`WebhookEvent`, unique per provider event id). A failure returns 500 so the provider retries; duplicates are acknowledged without reprocessing.
  - The return page (`/orders/[token]?session_id=…`) and the PayPal capture also confirm, verified server-to-server. Whichever arrives first confirms the order; the rest are no-ops (`markOrderPaid` is idempotent).
- **Inventory:** confirming a payment converts the order's stock holds into sales (one `SALE` ledger entry per line). A payment that arrives for an expired checkout is still recorded and flagged for attention, never silently dropped.
- **Idempotency:** every provider call carries a key (session, coupon, PayPal order, capture, refund), and checkout start keeps its per-attempt key, so retries never create a second charge, order, or refund.
- **Admin orders:** see [Order management](#order-management).
- **Refunds:** `refundOrderPayment` (and the `refundOrderAction` admin action, used by the order screen) records the refund first, then calls Stripe or PayPal with an idempotency key. Refunds made in the Stripe or PayPal dashboards arrive by webhook and are recorded too. Refunds never exceed what was paid, and returned stock goes back through fulfillment (`RETURNED` with restock).
- **Emails:** see [Transactional email](#transactional-email). Payment and refund emails are outbox events written with the change they describe.
- **Availability:** Settings → Payments turns providers on or off; a provider is only offered when its keys are set too. With none available, checkout says so before holding any stock.
- **Local webhooks:** `stripe listen --forward-to localhost:3000/api/webhooks/stripe` prints the signing secret to use as `STRIPE_WEBHOOK_SECRET`. For PayPal, create a sandbox REST app (client id and secret) and register a webhook pointing at a public tunnel URL; its id is `PAYPAL_WEBHOOK_ID`. To turn PayPal off (e.g. an ineligible account or country), untick it in Settings → Payments or leave its keys unset.
- **Tests:** e2e runs against `tests/e2e/mock-stripe.mjs`, which checks the secret key and computes session totals from what the server sends, and `tests/e2e/mock-paypal.mjs` (OAuth, Orders v2 with approval state and request-id idempotency, refunds, webhook verification). The PayPal SDK and Stripe.js aren't loaded in e2e; the buyer's approval is simulated at the mock. Integration tests use fakes for both providers and Stripe's real webhook signing.

## Order management

`/admin/orders` and `/admin/orders/[id]`, built on `lib/services/fulfillment.ts` (workflow), `lib/services/admin-orders.ts` (list, exports, detail), and `lib/actions/admin-orders.ts`.

- **Statuses stay separate:** `OrderStatus` (pending → confirmed → completed / cancelled), `PaymentStatus` (unpaid → paid → refunded, from verified provider results only), `FulfillmentStatus` (unfulfilled → processing → packed → shipped → delivered / returned), and `ShipmentStatus` per parcel. The workflow staff see (Pending payment → Paid → Processing → Packed → Shipped → Delivered, or Cancelled / Returned) is derived by `orderStage()` and never stored.
- **List:** order number, date, customer, total, payment method and status, fulfilment, shipping status, and tracking number. Search by order number, email, name, phone, tracking number, or Stripe/PayPal id; filter by stage, payment, fulfilment, method, date range, and needs-attention; sort by date, total, or number; paginated. **Export CSV** downloads the same filtered list (up to 5,000 rows; formula-like values are neutralised).
- **Detail:** line items with image, SKU, size, colour, quantity, original and charged prices, and discounts; totals; contact details; shipping and billing addresses; payment references; refunds; shipment history; internal notes; and a timeline merging status changes, refunds, notes, emails, and queued notifications. **Packing slip** (`/admin/print/orders/[id]`, no prices) and **Export** (one order's lines as CSV).
- **Actions:** mark processing, mark packed, create shipment (carrier from a list with tracking-link templates, or "other"; tracking number; optional https tracking link), edit tracking, mark shipped (needs a shipment), mark delivered (completes the order), mark returned (optional restock), cancel (until shipped; voids an unshipped label; owners/admins, optionally refunding through Stripe/PayPal), refund in full or part (owners/admins), and notes. Staff can fulfil; owners and admins can also cancel and refund.
- **Safety:**
  - Every step locks the order row, checks the transition table, and refuses screens that are out of date (the admin's last-seen status is sent along). Repeating a step is a no-op, so double clicks and retries never duplicate history, shipments, or notifications; one open shipment per order.
  - Irreversible actions ask for confirmation. Nothing in the admin can mark an order paid.
  - Order line prices are a snapshot: a database trigger rejects any change to unit price, compare-at price, quantity, or line totals.
  - History: `OrderStatusHistory` (order, payment, fulfilment, and shipment changes with who made them), `OrderNote`, and the admin audit log.
- **Notifications (transactional outbox):** creating a shipment, changing its tracking number, shipping, delivering, and cancelling a paid order each write an `OutboxEvent` in the same transaction (unique `dedupeKey`, so never twice). `processOutbox()` runs from the cron job, claims due events with `FOR UPDATE SKIP LOCKED`, delivers them through registered handlers, and retries with backoff (up to 8 attempts, then `FAILED`). Handlers live in `lib/services/notifications.ts`; see [Transactional email](#transactional-email).

## Transactional email

Resend with React Email templates (`react-email` 6). Everything is sent from the server; nothing is sent from the browser or from the checkout success page.

| Email                 | Trigger                                                                                                           | To                                                                             |
| --------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Order confirmation    | Verified payment (`markOrderPaid` → `order.paid`)                                                                 | Customer                                                                       |
| New order             | Verified payment (`order.paid`)                                                                                   | Store (`ADMIN_NOTIFICATION_EMAIL`), with a link to the admin order page        |
| Shipping confirmation | Admin marks the order shipped (`shipment.shipped`); again if the tracking number changes afterwards               | Customer: carrier, tracking number, tracking link                              |
| Delivery confirmation | Order marked delivered (`shipment.delivered`)                                                                     | Customer                                                                       |
| Payment failed        | A payment that was processing is later declined (`payment.failed`). Instant declines show on the checkout instead | Customer, with a link to pay another way while the hold lasts                  |
| Refund confirmation   | Refund completed at Stripe/PayPal (`refund.succeeded`; reversals excluded)                                        | Customer                                                                       |
| Review invitation     | `Settings → Reviews → Days after delivery` (default 7) after delivery, if not returned                            | Customer, one single-use link per purchased product (`/reviews/write?token=…`) |
| Contact form          | Valid contact form message (`contact.submitted`; the message is stored first)                                     | Store, reply-to the sender                                                     |
| Order cancelled       | A paid order is cancelled                                                                                         | Customer                                                                       |

- **How it works:** the change and its `OutboxEvent` commit together. Right after commit (webhook, PayPal capture route, admin action, contact form) the event is delivered; the cron job (`/api/cron/release-expired`) delivers anything left. Each email has an idempotency key (`EmailEvent.idempotencyKey`, also sent to Resend as `Idempotency-Key`), so retries, webhook redeliveries, and page reloads never send an order or shipping email twice.
- **Failures:** a provider outage, rate limit, or network error is retried with backoff (up to 8 attempts); a permanent error (invalid address, unverified domain, missing configuration) fails at once. Either way the order is unaffected. Every attempt is recorded (`EmailEvent.attempts`, error, status). **Admin → Notifications** lists failures with **Retry** (also on each order's Notifications panel); retrying never resends an email that already went out.
- **Delivery status:** with `RESEND_WEBHOOK_SECRET` set, `POST /api/webhooks/resend` (Svix-signed, verified) records delivered, bounced, complained, and failed per email.
- **Design:** cream paper (`#EDE5D6`), washed-black type, minimal rules, one fluid 560px column, table-based order lines and totals, large link buttons, a plain-text alternative, and support contact details in every footer. Templates live in `lib/email/templates/`; preview them with sample data from Admin → Notifications (or `pnpm email:dev`).

### Development and test

- Without `RESEND_API_KEY`, sends are recorded as failed ("not configured") and nothing is sent; configure it and retry from Admin → Notifications.
- To send real emails while developing, set `RESEND_API_KEY` and either `EMAIL_FROM="VVRUE <onboarding@resend.dev>"` (Resend's test sender; it only delivers to your own Resend account address) or your verified domain, and set `EMAIL_TEST_RECIPIENT` to your inbox (or `delivered@resend.dev`) so customers' addresses are never emailed.
- Admin → Notifications → **Send test email** checks the whole setup with the order confirmation design.
- E2E runs against `tests/e2e/mock-resend.mjs` (`RESEND_BASE_URL`), which checks the API key and sender domain, honours idempotency keys, and lets tests read sent emails and inject failures.

### Production setup

1. In Resend → Domains, add your sending domain (e.g. `mail.your-domain.com`), add the SPF and DKIM DNS records it shows, and wait for **Verified**. Adding DMARC (`_dmarc` TXT, `p=none` to start) improves deliverability.
2. Create an API key with sending access (full access also lets Admin → Notifications confirm the domain is verified). Set `RESEND_API_KEY`, `EMAIL_FROM="VVRUE <orders@mail.your-domain.com>"`, `ADMIN_NOTIFICATION_EMAIL`, and `NEXT_PUBLIC_SITE_URL` (links in emails). Leave `EMAIL_TEST_RECIPIENT` empty.
3. In Resend → Webhooks, add `https://your-domain.com/api/webhooks/resend` for `email.delivered`, `email.bounced`, `email.complained`, `email.failed`, and `email.suppressed`; set its signing secret as `RESEND_WEBHOOK_SECRET`.
4. Make sure the cron job runs every few minutes (it delivers retries and scheduled review invitations).
5. Open Admin → Notifications: all checks should be green; send a test email.

## Analytics, SEO, performance, and operations

### Analytics (`/admin/analytics`)

- **What counts:** orders whose payment was verified by Stripe or PayPal (`paidAt` set; payment status paid, partially refunded, or refunded), attributed to the UTC day they were paid, in the store currency. Unpaid, pending, and failed checkouts never count.
- **Refunds:** _net revenue_ = order totals − refunds of those orders. _Refunds issued_ separately reports refunds completed in the period (whenever the order was paid), split into shop refunds and PayPal reversals.
- **Reports:** revenue over time (with a table view), paid orders, average order value (before refunds), units sold, best-selling T-shirts and hoodies (and any other category), sales by collection, discount code usage and sale markdowns, payment method distribution, refund totals, current low-stock items, and returning customers (customers whose email had an earlier paid order; counts only).
- **Filters and export:** presets (7/30/90 days, 12 months, year to date) or any custom range (up to 3 years); each report downloads as CSV (`/api/admin/analytics/export?report=…`, audited).
- **No personal data:** analytics and its exports never contain names, emails, or addresses. The storefront has no third-party analytics scripts.

### SEO

- Titles and descriptions per page (with product, collection, and category SEO fields in the admin), canonical URLs, Open Graph and Twitter cards, `product:availability` / `product:price:*` meta on product pages.
- Structured data: `Product` (offers per variant with price, availability, condition, URL; aggregate rating from approved reviews) and `BreadcrumbList` on product and collection pages, serialized safely (`components/seo/json-ld.tsx`).
- `sitemap.xml` (products, collections, categories, pages) and `robots.txt` (keeps admin, API, checkout, order, review, and newsletter token pages out of search).
- Clean URLs (`/products/[slug]`, `/collections/[slug]`, `/pages/[slug]`, permanent redirects for moved ones). Images always have alt text (editor alt, or "Product in Colour, back view"). Each page has one `h1` and an unbroken heading outline (checked by e2e).

### Performance

- Cloudinary images use `f_auto,q_auto,w_*` through the Next.js image loader with responsive `sizes`; other images go through Next's optimizer (AVIF/WebP). Images below the fold lazy-load.
- Fonts via `next/font` (self-hosted, no layout shift). Pages are server-rendered with partial prerendering and `"use cache"` data, invalidated by tag when catalog or CMS content changes.
- Code splitting: Recharts (dashboard, analytics), the checkout payment step (Stripe.js and PayPal SDK wrappers), and the product lightbox load on demand. Motion uses `LazyMotion` with the small feature set.
- Database indexes for the hot paths, including `Order(currency, paidAt)` for revenue reports and `Refund(status, processedAt)`.

### Security

- Authorization on every admin page, action, and API route (enforced by a test), Zod validation on every input, rate limits on admin sign-in and public forms (contact, newsletter, reviews), `__Host-` secure cookies for admin sessions, verified webhooks (Stripe signatures, PayPal verify API, Resend/Svix), signed and type-restricted uploads verified with Cloudinary, and Markdown/plain-text rendering only (no raw HTML).
- Headers: Content-Security-Policy (sources limited to this site, Stripe, PayPal, and Cloudinary; `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`; violations reported to `/api/csp-report`), HSTS, `X-Frame-Options: DENY`, `nosniff`, Referrer-Policy, Permissions-Policy, COOP. Nonce-based CSP isn't used because it rules out partially prerendered pages.

### Logging and monitoring

- `lib/observability/logger.ts`: structured logs (JSON lines in production), with secrets, tokens, connection strings, and email addresses masked before anything is written. Set `LOG_LEVEL` to tune.
- `instrumentation.ts` reports every unhandled server error (Server Components, actions, route handlers) with its digest and route, without query strings. Client error boundaries report to `/api/monitoring/client-error` (same-origin, rate limited).
- **Integration point:** set `MONITORING_WEBHOOK_URL` (and optionally `MONITORING_WEBHOOK_TOKEN`) to receive every error as a JSON POST, for alerting or an error tracker; `MONITORING_LEVEL=warn` also forwards warnings such as CSP violations. `/api/health` checks the database for uptime monitors.
- Failures degrade gracefully: error boundaries with retry for the store, checkout, and admin; emails and notifications retry in the outbox without affecting orders; payments and webhooks are idempotent.

## Deployment

Production runs on Vercel (Pro) with managed PostgreSQL. Start with [docs/deployment.md](docs/deployment.md), which covers:

- environment variables, the production guard, and pooled vs. direct database URLs;
- migrations, backups and restore;
- the admin password hash;
- live Stripe webhooks, PayPal production, Cloudinary, and Resend DNS;
- custom domain, monitoring, alerting, and rollback.

Then work through [docs/deployment-checklist.md](docs/deployment-checklist.md) and the manual [UAT plan](docs/uat-plan.md).

- `vercel.json`:
  - builds with `pnpm vercel-build`, so migrations run before the build;
  - schedules `/api/cron/release-expired` every 5 minutes;
  - gives the cron and webhook functions room to finish.
- **Production guard:** a Vercel production deployment won't build or boot with unsafe settings (`lib/env-production.ts`):
  - localhost or http site URL, or a local or non-TLS database;
  - mock API hosts or `EMAIL_TEST_RECIPIENT`;
  - missing secrets;
  - test or sandbox payment credentials. These pass only with an explicit `ALLOW_TEST_PAYMENTS=1`.

  Payment providers are never switched to live mode automatically.

- CI (`.github/workflows/ci.yml`) runs format, lint, typecheck, unit, integration (Postgres service), and Playwright against mocks, with no real credentials.

## Brand (VVRUE)

- **One source:** `lib/brand.ts` holds the brand name, legal name, tagline, description, and the order, SKU, and discount-code prefixes. Code reads `BRAND` instead of writing the name out. Store owners can still change the name, copy, logo, and favicon in Admin → Settings.
- **Logo files:** the original VVRUE artwork goes in `public/brand/` (file list in `public/brand/README.md`). Then fill in `BRAND_LOGOS` in `lib/brand.ts` with each file's path and real width and height. Until then, the logo is the brand name typeset in the display face (`components/shared/logo.tsx`), and the favicon and app icon are neutral placeholders.
  - `BrandLogo` picks light or dark artwork per surface and keeps the aspect ratio.
  - The share card (`/api/og`), app icon, manifest, favicon, Organization structured data, and email header switch to the official files automatically.
- **Existing databases:** `pnpm brand:migrate` lists brand-facing content still stored with the old name (settings, CMS, SEO fields, alt text), and `--apply` updates it. It never touches orders, payments, reviews, codes, SKUs, slugs, or history, and it's safe to re-run.
- **Kept on purpose:**
  - order numbers stay `VV-001042`; the parser also accepts `VVRUE-`;
  - storage keys, signing contexts, and payment idempotency keys keep their `vv` prefix, so wishlists, sessions, review links, and payment retries keep working;
  - database names and the Cloudinary upload folder are unchanged.

## Design system

- **Palette:** Washed Black `#181817`, Vintage Cream `#EDE5D6`, Faded Olive `#777B63`, Burnt Rust `#A44C32`, Dusty Taupe `#B6AA98`. These are available as `bg-ink`, `text-rust`, and similar utilities, and are mapped to semantic tokens (`bg-background`, `text-muted-foreground`, `bg-highlight`, …). Text colour pairs meet WCAG AA. Plain olive fails AA for small text, so small text uses `olive-ink`.
- **Inverted sections:** add the `dark` class to any wrapper to flip its tokens to cream-on-black. The footer and admin sidebar use this.
- **Type:** Anton (`font-display`, poster headlines), Archivo (`font-sans`, body), Instrument Serif (`font-serif`, editorial italics), JetBrains Mono (`font-mono` / `.eyebrow`, labels and prices).
- **Texture:** a static SVG film grain on `body` and on `.dark` sections. It has no animation and no compositing cost.
- **Motion:** Motion for React loads through `LazyMotion` with `domAnimation` and strict `m.*` components, which keeps the bundle small. `MotionConfig reducedMotion="user"` plus a global `prefers-reduced-motion` CSS override drop travel, wipes, and marquees. Most interactions run 150–400ms with ease-out-expo. Primitives live in `components/animations/`:
  - `Reveal`, `TextReveal`, `ImageReveal`, `StaggerGroup`, `Marquee`;
  - page entrance via `app/(store)/template.tsx`.
- **Header:** a database-driven announcement strip, a sticky header that compacts on scroll, a Radix NavigationMenu mega menu (≥1024px), and a Radix Dialog drill-down drawer (<1024px) with safe-area padding. The cart drawer is a Radix Dialog with a Motion slide.
- **Showcase:** `/design-system` (noindex, disallowed in robots.txt) shows tokens, type, buttons, badges, forms, live product cards, editorial sections, motion demos, drawers, and states.
- **Caching:** header, footer, and mega-menu data come from `getStoreChrome()` (`"use cache"`, tagged `navigation` / `banners` / `collections`). Pages prerender with this data, so **`next build` needs a reachable `DATABASE_URL`**.

## Conventions

- **Money** is stored and computed as integer minor units (cents). Prices and discounts are always resolved on the server and never taken from the client.
- **Mutations** are Server Actions that re-validate input with Zod, check authorization on the server, and return an `ActionResult`.
- **Caching:** Cache Components is enabled. Uncached data (database reads) must sit under a `<Suspense>` boundary or `loading.tsx`, or be wrapped in `"use cache"` with a `cacheTag` for revalidation.
- **Admin access:** admin pages call `requireAdminPage()`, admin Server Actions are built with `adminAction()`, admin Route Handlers with `adminRoute()`, and admin data loaders call `requireAdmin()`. `tests/unit/admin-guard-coverage.test.ts` fails if a new admin entry point skips them.
