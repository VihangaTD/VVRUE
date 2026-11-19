# vv-store database

PostgreSQL 18 · Prisma ORM 7 (`prisma-client` generator, `@prisma/adapter-pg`)

- Schema: [`prisma/schema.prisma`](../prisma/schema.prisma)
- Migrations: [`prisma/migrations/`](../prisma/migrations/)
- Services (typed data access): [`lib/services/`](../lib/services/)

## Conventions

| Topic          | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Money**      | `Int` in minor units (cents) next to an ISO 4217 `currency` (`CHAR(3)`). No floats or decimals in application code.                                                                                                                                                                                                                                                                                                                                    |
| **IDs**        | `cuid2` strings. Orders also have a sequential `orderNumber` that starts at 1001 and is displayed as `VV-001001`.                                                                                                                                                                                                                                                                                                                                      |
| **Timestamps** | `createdAt` / `updatedAt` on mutable tables. Lifecycle stamps (`publishedAt`, `paidAt`, `cancelledAt`, …) where relevant.                                                                                                                                                                                                                                                                                                                              |
| **Deletion**   | Products and variants are **archived**, never hard-deleted once referenced. `InventoryAdjustment` uses `onDelete: Restrict`, so a variant with stock history can't be deleted by accident. The only exception is the admin's explicit permanent delete, allowed for unpublished products that were never ordered or reviewed; it clears their ledger first. Order lines keep immutable snapshots, and their product/variant links fall back to `NULL`. |
| **Card data**  | Never stored. `Payment` keeps provider references (`cs_…`, `pi_…`, PayPal order/capture ids) and an optional `methodType` such as `"card"`.                                                                                                                                                                                                                                                                                                            |
| **Secrets**    | Admin session tokens, newsletter confirmation tokens: only SHA-256 hashes are stored. `AdminUser.passwordHash` is never selected into request context (`adminUserSafeSelect`).                                                                                                                                                                                                                                                                         |
| **Validation** | JSON columns (`SiteSetting.value`, `SizeGuide.measurements`, `HomepageSection.settings`) are parsed with Zod schemas in [`lib/validations/`](../lib/validations/) on every read and write.                                                                                                                                                                                                                                                             |

## Database-level integrity (hand-written SQL)

Prisma's schema language can't express CHECK constraints, so the init migration adds them:

- Non-negative prices, stock, and money on every money/stock column. Order and line amounts must be internally consistent:
  - `total = subtotal − discountTotal + shippingTotal + taxTotal`
  - `lineSubtotal = unitPrice × quantity`
  - `lineTotal = lineSubtotal − discountTotal`
- `0 ≤ reservedStock ≤ stock` on every variant.
- Refund limits: `amountRefunded ≤ total` on orders and `≤ amount` on payments.
- Discount rules:
  - percentages are 1–100;
  - fixed amounts are positive and require a currency;
  - free-shipping codes have value 0;
  - codes are upper-case;
  - the end of a time window must come after its start.
- Review ratings are 1–5. Customer and subscriber emails are lower-case. Currencies match `^[A-Z]{3}$` and colour hex values match `#RRGGBB`.
- The order-number sequence starts at 1001.

## Concurrency and idempotency

| Risk                         | Protection                                                                                                                                                                                                                                                                                                                |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overselling                  | `reserveStock` uses one conditional `UPDATE … WHERE stock − reservedStock >= qty`. A failed line rolls back the whole checkout transaction. The DB CHECK backs this up.                                                                                                                                                   |
| Duplicate orders             | `Order.idempotencyKey` is unique. A retried or concurrent `createOrderFromCart` returns the original order. `Order.cartId` is unique, so a cart backs at most one open checkout; a new attempt cancels the old pending one.                                                                                               |
| Duplicate payment processing | `Payment (provider, providerReference)` and `(provider, providerPaymentId)` are unique. `markOrderPaid` takes a `SELECT … FOR UPDATE` lock on the order and is a no-op if the payment already succeeded.                                                                                                                  |
| Duplicate webhooks           | `WebhookEvent (provider, eventId)` is unique. `claimWebhookEvent` atomically moves `RECEIVED/FAILED → PROCESSING` (stamping `lockedAt`), and only one delivery can win; an overlapping delivery gets 409 and is retried. A claim left by a crashed run goes stale after 10 minutes and the next redelivery takes it over. |
| Duplicate emails             | `EmailEvent.idempotencyKey` is unique (e.g. `order-confirmation:<orderId>`). A key can be re-sent only after a recorded failure.                                                                                                                                                                                          |
| Discount over-use            | `claimDiscountUsage` increments `usageCount` with `WHERE usageLimit IS NULL OR usageCount < usageLimit`. Uses are released if an unpaid order is cancelled or expires.                                                                                                                                                    |
| Refund over-run              | Refunds lock the order, then check `amount − amountRefunded − pendingRefunds`. Idempotent per `providerRefundId`.                                                                                                                                                                                                         |

Every multi-step change (checkout, payment, cancellation, fulfillment, refund, stock adjustment) runs inside `prisma.$transaction`.

## Order lifecycle

Three statuses are tracked **independently**. All changes are appended to `OrderStatusHistory` with the actor (system, admin, customer, or webhook).

```
OrderStatus        PENDING ──► CONFIRMED ──► COMPLETED
                      └──────────┴──► CANCELLED

PaymentStatus      UNPAID ─► PENDING ─► PAID ─► PARTIALLY_REFUNDED ─► REFUNDED
                      └──► FAILED ──┘

FulfillmentStatus  UNFULFILLED ─► PROCESSING ─► SHIPPED ─► DELIVERED ─► RETURNED
```

1. **Checkout** (`createOrderFromCart`) creates a `PENDING` / `UNPAID` order and holds stock for `checkout.reservationMinutes`. It records:
   - re-priced line snapshots, priced for the destination (shipping methods and tax rate from settings);
   - the discount claim;
   - the contact `phone` and the `paymentProvider` the shopper chose (no payment data).

   The idempotency key is `sha256(cartToken:attemptId)`. An ended attempt (cancelled or expired) can't be replayed.

2. **Payment** (`markOrderPaid`) sets the order to `CONFIRMED` / `PAID`, converts the holds into sales (`InventoryAdjustment` with reason `SALE`), and marks the cart `CONVERTED`. Anomalies set `requiresAttention` with a reason instead of being silently accepted or rejected:
   - the paid amount doesn't match the order total;
   - payment arrived after expiry, or stock ran out;
   - a duplicate payment.
3. **Expiry** (`expireStaleOrders`, run by `releaseExpiredCheckouts` from `/api/cron/release-expired` and a throttled sweep on checkout traffic) cancels unpaid orders past `expiresAt` and releases holds (`EXPIRED`) and discount uses. Shoppers can also cancel their own pending checkout, which releases holds as `RELEASED`.
4. **Fulfillment** (`updateFulfillmentStatus`) only applies to paid orders. `SHIPPED` creates a `Shipment`. `DELIVERED` completes the order. `RETURNED` can restock.
5. **Refunds** (`recordRefund`, `markRefundSucceeded`) update `Payment.amountRefunded`, `Order.amountRefunded`, and the payment status. Fulfillment is untouched.

## Entity relationships

### Catalog

```mermaid
erDiagram
  ProductCategory ||--o{ Product : categorises
  ProductCategory ||--o{ ProductCategory : "parent of"
  SizeGuide |o--o{ Product : "measures"
  Product ||--|{ ProductVariant : has
  Product ||--o{ ProductImage : shows
  MediaAsset ||--o{ ProductImage : "file for"
  Product ||--o{ ProductCollection : "listed in"
  Collection ||--o{ ProductCollection : contains
  MediaAsset |o--o{ Collection : "hero of"
  ProductVariant ||--o{ InventoryAdjustment : "stock ledger"
  ProductVariant ||--o{ InventoryReservation : "held by"
```

### Cart, checkout, and orders

```mermaid
erDiagram
  Cart ||--o{ CartItem : contains
  ProductVariant ||--o{ CartItem : "added as"
  Cart |o--o| Order : "converted to"
  Customer |o--o{ Order : places
  Order ||--|{ OrderItem : "snapshots"
  Product |o--o{ OrderItem : "was"
  ProductVariant |o--o{ OrderItem : "was"
  Order ||--|{ OrderAddress : "ships/bills to"
  Order ||--o{ Payment : "paid by"
  Payment ||--o{ Refund : "refunded via"
  Order ||--o{ Refund : has
  Order ||--o{ Shipment : "shipped in"
  Order ||--o{ OrderStatusHistory : logs
  Order ||--o{ InventoryReservation : holds
  Order ||--o{ InventoryAdjustment : "caused"
```

### Promotions

```mermaid
erDiagram
  PromotionCampaign ||--o{ ProductPromotion : discounts
  Product ||--o{ ProductPromotion : "on sale via"
  PromotionCampaign |o--o{ Discount : groups
  PromotionCampaign |o--o{ Banner : "advertised by"
  Discount ||--o{ DiscountRedemption : "used in"
  Order ||--o{ DiscountRedemption : applies
  Customer |o--o{ DiscountRedemption : redeems
```

### Content, marketing, and operations

```mermaid
erDiagram
  MediaAsset |o--o{ HomepageSection : illustrates
  Collection |o--o{ HomepageSection : features
  MediaAsset |o--o{ Banner : illustrates
  NavigationItem |o--o{ NavigationItem : "parent of"
  Product ||--o{ CustomerReview : receives
  Order |o--o{ CustomerReview : verifies
  Customer |o--o{ CustomerReview : writes
  NewsletterSubscriber |o--o{ EmailEvent : receives
  Order |o--o{ EmailEvent : triggers
  AdminUser ||--o{ AdminSession : "signed in via"
  AdminUser |o--o{ AdminAuditLog : performed
  AdminUser |o--o{ SiteSetting : "last updated"
  AdminUser |o--o{ OrderStatusHistory : changed
  AdminUser |o--o{ Refund : issued
  AdminUser |o--o{ InventoryAdjustment : adjusted
  AdminUser |o--o{ MediaAsset : uploaded
  AdminUser |o--o{ CustomerReview : moderated
```

## Model reference

### Catalog

| Model                   | Purpose                                         | Key fields and rules                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Product**             | A sellable style.                               | `slug` unique. `status` is `DRAFT`, `PUBLISHED`, or `ARCHIVED`, plus an `isActive` kill switch. Storefront visibility requires `PUBLISHED` and active. `basePrice`, `compareAtPrice`, `currency`. `fit` (`OVERSIZED`, `BOXY`, `RELAXED`, `REGULAR`, `SLIM`, `CROPPED`). Also `material`, `fabricWeightGsm`, `careInstructions`, `washFinish` (vintage wash/finish), `tags[]` (GIN index), SEO fields, merchandising flags (`isFeatured`, `isNewArrival`, `isBestSeller`), and `publishedAt` / `archivedAt`. Also `unitsSold`, maintained by the order services for best-selling sorts, and `search_vector`, a generated weighted `tsvector` (name A, tags B, short description C, description D) with a GIN index. |
| **ProductVariant**      | Size × colour unit.                             | `sku` unique. `(productId, size, color)` unique. Optional `price` / `compareAtPrice` override the product's. `stock` is units on hand; `reservedStock` is held by unpaid orders. Available = `stock − reservedStock`. Also `lowStockThreshold`, `colorHex`, `weightGrams`, `barcode` (unique), `isActive` / `archivedAt`.                                                                                                                                                                                                                                                                                                                                                                                          |
| **ProductImage**        | Ordered gallery entry.                          | `type`: `FRONT`, `BACK`, `DETAIL`, or `LIFESTYLE`. Optional `color` ties a shot to one colourway. `alt` is required. Points to a `MediaAsset`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **ProductCategory**     | Primary taxonomy (Tees, Hoodies).               | `slug` unique. Optional `parentId` tree. SEO fields. Each product has exactly one category.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **Collection**          | Curated, many-to-many grouping (drops, series). | `slug` unique, `isFeatured`, `position`, optional `heroImage`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **ProductCollection**   | Product ↔ Collection join.                      | Composite primary key `(productId, collectionId)`. `position` controls order within the collection.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **SizeGuide**           | Measurement table shared by products.           | `measurements` JSON: `{ columns[], rows[{ size, values[] }] }`. `unit` is `CM` or `IN`. Plus `fitNotes`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **InventoryAdjustment** | Append-only stock ledger.                       | `delta` (non-zero), `stockAfter`, `reason` (`INITIAL_STOCK`, `RESTOCK`, `SALE`, `RETURN`, `CANCELLATION`, `DAMAGE`, `CORRECTION`). Optional `orderId` and `adminUserId`. `SUM(delta)` always equals `stock`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

### Customers, cart, and checkout

| Model                    | Purpose                                                            | Key fields and rules                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------ | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Customer**             | Shopper identity by email. Created at guest checkout. No password. | `email` unique and lower-case. Names and phone are filled in but never overwritten. `acceptsMarketing` only opts in automatically.                                                                                                                                                                                                                                                                                                           |
| **Cart**                 | Server-side bag.                                                   | `token` (random, httpOnly cookie) unique. `status` is `ACTIVE`, `CONVERTED`, or `ABANDONED`. `discountCode` is re-validated on every pricing. Also `expiresAt` and `currency`.                                                                                                                                                                                                                                                               |
| **CartItem**             | Line in a cart.                                                    | `(cartId, variantId)` unique, `quantity > 0`. **No price column**: prices are always recomputed server-side.                                                                                                                                                                                                                                                                                                                                 |
| **InventoryReservation** | A stock hold.                                                      | `quantity`, `status` (`ACTIVE`, `CONSUMED`, `RELEASED`, `EXPIRED`), `expiresAt`. Linked to an order (or a cart, for future cart-level holds).                                                                                                                                                                                                                                                                                                |
| **Order**                | A purchase.                                                        | `orderNumber` (sequence), `publicToken` (guest status link), `idempotencyKey` (unique), `cartId` (unique), `email`, optional `customerId`. Three independent statuses. Money: `subtotal`, `discountTotal`, `shippingTotal`, `taxTotal`, `total`, `amountRefunded`. Snapshots: `discountCode`, `shippingMethodCode/Name`, `taxRateBps`. Plus `requiresAttention` / `attentionReason`, lifecycle timestamps, and `expiresAt` for unpaid holds. |
| **OrderItem**            | Immutable line snapshot.                                           | Name, slug, variant title, SKU, size, colour, image URL, `unitPrice`, `compareAtPrice`, `quantity`, `lineSubtotal`, allocated `discountTotal`, `lineTotal`. `productId` / `variantId` become `NULL` if the catalog row is ever removed.                                                                                                                                                                                                      |
| **OrderAddress**         | Shipping and billing addresses.                                    | `(orderId, type)` unique. `country` is ISO alpha-2.                                                                                                                                                                                                                                                                                                                                                                                          |
| **Payment**              | One provider attempt.                                              | `provider` is `STRIPE` or `PAYPAL`. `providerReference` (Checkout Session id / PayPal order id) and `providerPaymentId` (PaymentIntent / capture id) are unique per provider. Attempt `status`, `amount`, `amountRefunded`, `methodType`, `failureReason`.                                                                                                                                                                                   |
| **Shipment**             | A parcel.                                                          | `carrier`, `trackingNumber`, `trackingUrl`, `status`, `shippedAt` / `deliveredAt`.                                                                                                                                                                                                                                                                                                                                                           |
| **OrderStatusHistory**   | Audit trail of status changes.                                     | `kind` (`ORDER`, `PAYMENT`, `FULFILLMENT`), `fromStatus` → `toStatus`, `actorType`, optional `adminUserId`, `note`.                                                                                                                                                                                                                                                                                                                          |
| **Refund**               | Money returned.                                                    | `amount > 0`, `status` (`PENDING`, `SUCCEEDED`, `FAILED`, `CANCELLED`), `providerRefundId` unique, `reason`, optional issuing admin.                                                                                                                                                                                                                                                                                                         |

### Promotions

| Model                                    | Purpose                                    | Key fields and rules                                                                                                                                                                                                                                                                                                                                |
| ---------------------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Discount**                             | Code entered at checkout.                  | `code` unique and upper-case. `type` is `PERCENTAGE` (1–100), `FIXED_AMOUNT` (minor units and currency), or `FREE_SHIPPING`. `minimumSubtotal`, `usageLimit` / `usageCount`, `perCustomerLimit`, time window, optional `campaignId`. `appliesTo` (`ORDER` / `PRODUCTS` / `COLLECTIONS`), `maxDiscountAmount`, `firstOrderOnly`, `excludeSaleItems`. |
| **DiscountRedemption**                   | One use of a code by an order.             | `(discountId, orderId)` unique. `amount` saved, plus `email` for per-customer limits. Deleted if the unpaid order is cancelled or expires.                                                                                                                                                                                                          |
| **PromotionCampaign**                    | Automatic, time-boxed sale.                | `type` is `PERCENTAGE` (1–90) or `FIXED_AMOUNT`. `priority` (highest wins), `startsAt` / `endsAt`, `isActive`. A product's scheduled sale from the editor is a campaign with slug `product-sale-<productId>`.                                                                                                                                       |
| **ContentDocument**                      | Draft/publish state for site-wide content. | `key` (`homepage`, `navigation`, `announcements`, `footer`), `draft` (validated JSON, null when nothing is pending), `published` (copy-only documents), `version`, and who saved or published it.                                                                                                                                                   |
| **ContentRevision**                      | Published versions of a document.          | `version` (unique per document), `snapshot`. Restoring loads a snapshot into the draft.                                                                                                                                                                                                                                                             |
| **DiscountProduct / DiscountCollection** | Targets of a product or collection code.   | Used when `Discount.appliesTo` is `PRODUCTS` or `COLLECTIONS`.                                                                                                                                                                                                                                                                                      |
| **PromotionCollection**                  | Collections covered by an automatic sale.  | For `appliesTo = COLLECTIONS`; matching `ProductPromotion` rows are kept in sync.                                                                                                                                                                                                                                                                   |
| **ProductPromotion**                     | Campaign ↔ Product join.                   | Composite primary key. Optional `overridePrice` sets a fixed sale price.                                                                                                                                                                                                                                                                            |

Pricing order ([`lib/pricing`](../lib/pricing/index.ts)):

1. Variant price, otherwise the product base price.
2. The best active campaign within the highest priority.
3. Compare-at is shown only when it's above the selling price.
4. The discount code is applied to the subtotal and allocated across lines.
5. Shipping is calculated; the free-shipping threshold is measured after the discount.
6. Exclusive tax is added (`rateBps`).

### Content and marketing

| Model                    | Purpose                                | Key fields and rules                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------ | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **HomepageSection**      | Ordered, schedulable homepage blocks.  | `type` (`HERO`, `MARQUEE`, `FEATURED_PRODUCTS`, `COLLECTION_SPOTLIGHT`, `CATEGORY_GRID`, `EDITORIAL`, `BANNER`, `NEWSLETTER`). Copy and CTA fields, optional media/collection, `settings` JSON validated per type. Plus `position`, `isActive`, time window.                                                                                                                        |
| **Banner**               | Announcement bar and promo banners.    | `placement`, `message`, optional link, media, or campaign. `priority`, time window.                                                                                                                                                                                                                                                                                                 |
| **MediaAsset**           | Registry of every image/video file.    | `provider` (`CLOUDINARY`, `LOCAL`, `EXTERNAL`). `(provider, storageKey)` unique (`storageKey` = Cloudinary public ID). Also `url`, dimensions, `format`, `bytes`, `durationSeconds`, `version`, `originalFilename`, `alt`, `folder`, uploader, and `status` (`ACTIVE`, `ARCHIVED`; archived files stay delivered where used but are hidden from pickers). Deleted only when unused. |
| **SiteSetting**          | Typed key/value configuration.         | Keys: `store`, `shipping` (methods, free threshold, allowed countries), `tax`, `checkout` (reservation minutes, cart TTL, max quantity). Schemas live in [`lib/validations/settings.ts`](../lib/validations/settings.ts). An invalid row throws instead of silently defaulting.                                                                                                     |
| **NavigationItem**       | Menus.                                 | `menu` (`HEADER`, `FOOTER_SHOP`, `FOOTER_HELP`, `FOOTER_SOCIAL`), `label`, `href`, `parentId` tree, `position`.                                                                                                                                                                                                                                                                     |
| **ContentPage**          | CMS pages (shipping, returns, about…). | `slug` unique, typed `blocks` (markdown / faq / contact / sizeGuides), `status` (`DRAFT` / `PUBLISHED`), SEO fields, and `draft` (unpublished edits, copied over on publish).                                                                                                                                                                                                       |
| **NewsletterSubscriber** | Double opt-in list.                    | `email` unique and lower-case. `status` is `PENDING`, `SUBSCRIBED`, or `UNSUBSCRIBED`. `confirmTokenHash` (SHA-256), `unsubscribeToken`, consent timestamps.                                                                                                                                                                                                                        |
| **CustomerReview**       | Product reviews.                       | `rating` 1–5, `status` (`PENDING`, `APPROVED`, `REJECTED`). `isVerifiedPurchase` is set from a paid order containing the product. Moderation fields.                                                                                                                                                                                                                                |

### Security and operations

| Model               | Purpose                         | Key fields and rules                                                                                                                                                                                                                                                 |
| ------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **AdminUser**       | Dashboard staff account.        | `email` unique, `passwordHash` (Argon2id; for the env-managed owner it mirrors `ADMIN_PASSWORD_HASH`), `role` (`OWNER`, `ADMIN`, `STAFF`), `isActive`, lockout fields (`failedLoginCount`, `lockedUntil`).                                                           |
| **AdminSession**    | Server-side session.            | `tokenHash` unique (SHA-256 of the sealed cookie's token), `expiresAt` (2 h idle, sliding; 12 h absolute from `createdAt`), `lastActiveAt`, IP and user agent, `revokedAt`, `credentialFingerprint` (HMAC of the admin credentials; a mismatch revokes the session). |
| **RateLimitBucket** | Fixed-window counters.          | `key` (e.g. `admin-login:ip:…`, `admin-login:email:<sha256>`), `count`, `resetAt`. Updated with one atomic upsert, so limits hold across instances.                                                                                                                  |
| **AdminAuditLog**   | Who did what.                   | `action` (e.g. `product.update`), `entityType` / `entityId`, `summary`, `changes` JSON. Keys matching password, secret, token, or hash are redacted automatically. Plus IP and user agent.                                                                           |
| **WebhookEvent**    | Inbound webhook log and dedupe. | `(provider, eventId)` unique. `status` (`RECEIVED`, `PROCESSING`, `PROCESSED`, `FAILED`, `IGNORED`), `attempts`, `lastError`, `payload`.                                                                                                                             |
| **EmailEvent**      | Outbound email log and dedupe.  | `idempotencyKey` unique, `template`, `toEmail`, `status` (`QUEUED`, `SENT`, `DELIVERED`, `BOUNCED`, `COMPLAINED`, `FAILED`), `providerMessageId` unique.                                                                                                             |

## Services

| Module                            | Responsibilities                                                                                                                                               |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `catalog.ts`                      | Published product listing (filters, sort, pagination) with live pricing; product detail; categories and collections; admin listing; draft → publish → archive. |
| `inventory.ts`                    | Availability, ledgered adjustments, reserve, consume, release, restock, late-payment sale.                                                                     |
| `cart.ts`                         | Token carts, quantity caps, discount apply/remove, cart summary.                                                                                               |
| `checkout.ts`                     | `buildQuote` (server-side pricing) and `createOrderFromCart` (idempotent, transactional).                                                                      |
| `orders.ts`                       | Payment attempts, `markOrderPaid`, failures, cancellation and expiry, fulfillment, refunds, admin and customer queries.                                        |
| `discounts.ts` / `promotions.ts`  | Code validation, atomic usage claims, active campaign rules.                                                                                                   |
| `customers.ts`                    | Upsert by email, admin list with lifetime spend.                                                                                                               |
| `content.ts`                      | Homepage sections (typed settings), banners, navigation trees, pages, media library.                                                                           |
| `newsletter.ts` / `reviews.ts`    | Double opt-in; review submission with verified-purchase detection, summaries, moderation.                                                                      |
| `webhooks.ts` / `email-events.ts` | Idempotent claim / complete / fail.                                                                                                                            |
| `admin-sessions.ts` / `audit.ts`  | Hashed session tokens; redacting audit log.                                                                                                                    |
| `settings.ts`                     | Typed get/set of `SiteSetting`.                                                                                                                                |

Services accept an optional `db` argument, so they compose inside a caller's transaction. They throw `DomainError` (`NOT_FOUND`, `VALIDATION`, `OUT_OF_STOCK`, `INVALID_DISCOUNT`, `INVALID_TRANSITION`, `CONFLICT`, `UNAVAILABLE`) for expected business failures.

## Demo seed

`pnpm db:seed` loads **demonstration content only**:

- 10 fictional products (8 published, 1 draft, 1 archived) with 108 variants, 56 SVG product illustrations labelled "DEMO", sale prices, a per-size price override, sold-out and low-stock sizes.
- 3 collections, 2 categories, 3 size guides.
- An active campaign and 4 discount codes (`WELCOME10`, `FREESHIP`, `VVDEMO15`, and the expired `SUMMER96`).
- Homepage sections, banners, menus, 7 content pages, settings with `demoMode: true`.
- 7 demo orders created through the real checkout/payment services, covering paid, shipped, delivered, partially refunded, pending, and cancelled states.
- Reviews.

How the demo data is marked:

- Every SKU starts with `DEMO-`.
- Every product is tagged `demo`.
- Payment references start with `demo_`.
- Emails use `@example.com`.

The seed refuses to run against a non-empty database, or in production unless `ALLOW_DEMO_SEED=1`.
