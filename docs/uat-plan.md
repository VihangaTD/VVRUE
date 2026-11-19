# Manual user acceptance test plan

Run this on the **production domain** before go-live. Use Stripe test mode and the PayPal sandbox (with `ALLOW_TEST_PAYMENTS=1`), then repeat the payment rows once with live credentials (deployment checklist, section C). Record each result as Pass or Fail with a note, and screenshot every failure.

**What you need**

- Admin credentials.
- Two customer inboxes you can read.
- A PayPal sandbox buyer account.
- Stripe test cards:
  - `4242 4242 4242 4242` (success)
  - `4000 0025 0000 3155` (3-D Secure)
  - `4000 0000 0000 9995` (declined)

  Use any future expiry date and any CVC.

- An iPhone (Safari) and an Android phone (Chrome).
- A desktop browser at full width and at about 1024 px.

**Automated coverage, for reference.** Unit, integration and Playwright tests already cover these paths against mocks:

- `tests/e2e/responsive.spec.ts` checks 320–1440 px.

This plan checks what mocks can't: real providers, real email, real devices, and real content.

## 1. Storefront browsing

| #   | Step                                                                                                                 | Expected                                                                                  |
| --- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| 1.1 | Open the home page on desktop and phone.                                                                             | Hero, sections, announcement bar and footer render; no layout shift, no sideways scroll.  |
| 1.2 | Phone: open the menu, follow each link, close with ✕ and with the back gesture.                                      | Menu opens and closes, focus returns to the menu button, every link resolves (no 404).    |
| 1.3 | Click every footer link.                                                                                             | All pages exist with real content; privacy and terms are final legal text.                |
| 1.4 | `/shop`: filter by size, colour and price; sort; clear filters. On phone, use the filter sheet.                      | Counts and results agree; the URL reflects filters; back and forward restore them.        |
| 1.5 | Search "tee", then a nonsense word.                                                                                  | Suggestions appear and results are relevant; the empty state shows for no matches.        |
| 1.6 | Product page: switch colour and size, open the gallery and lightbox, open the size guide.                            | Price, SKU and stock update per variant; sold-out sizes are marked and can't be added.    |
| 1.7 | Add to bag, change the quantity in the drawer, remove the item, and add it again.                                    | Drawer totals update; free-shipping progress is correct; the quantity can't exceed stock. |
| 1.8 | Add to wishlist, reload, open `/wishlist`.                                                                           | Item persists; it can be moved to the bag.                                                |
| 1.9 | Keyboard only (Tab, Enter, Esc) through header, product and checkout. Repeat with the OS "reduce motion" setting on. | Visible focus everywhere; overlays trap focus and close with Esc; animations are reduced. |

## 2. Checkout and payment

| #    | Step                                                                                                         | Expected                                                                                          |
| ---- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| 2.1  | Checkout with an empty or invalid form, then a full valid address.                                           | Inline errors name each field; the valid form reaches **Payment** with the order summary.         |
| 2.2  | Apply a valid discount code, an expired code, and a code below its minimum.                                  | The valid code reduces the total; the others show a clear reason; the total matches the summary.  |
| 2.3  | Pay by card `4242…`.                                                                                         | Lands on the order page as **Paid**; confirmation email arrives within a minute; stock decreases. |
| 2.4  | Pay by card `4000 0025 0000 3155` (3DS) and approve the challenge.                                           | Same as 2.3, after the challenge.                                                                 |
| 2.5  | Pay by card `4000 0000 0000 9995`.                                                                           | Decline message; still on payment, can retry; no paid order, no email.                            |
| 2.6  | Pay with PayPal (sandbox buyer), via popup and on a phone.                                                   | Approve in PayPal's window → order **Paid**; email received; PayPal shows the capture.            |
| 2.7  | Start PayPal, then cancel in PayPal's window.                                                                | Back on the payment step with a notice; hold kept; can pay by card instead.                       |
| 2.8  | Two browsers: buy the **last unit** of a variant in both at once.                                            | Only one succeeds; the other is told it's out of stock before paying.                             |
| 2.9  | Reach payment, then wait past the reservation window (or lower it in Settings temporarily). Then try to pay. | Checkout expires; stock returns within 5 minutes (cron); a fresh attempt works.                   |
| 2.10 | Stripe Dashboard → Webhooks, and PayPal → Webhook events.                                                    | Every delivery shows 200 / success; none stuck failing.                                           |

## 3. Orders, fulfilment, refunds (admin)

| #   | Step                                                                                  | Expected                                                                                                   |
| --- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 3.1 | Admin → Orders: find the 2.3 order; check lines, totals, address and payment details. | Matches what the customer saw; no card data shown.                                                         |
| 3.2 | Mark Processing → Packed → Shipped, with a carrier and tracking number → Delivered.   | Timeline records each step; shipping email with a working tracking link; delivered email if enabled.       |
| 3.3 | Partially refund the 2.6 PayPal order, then refund the rest.                          | PayPal shows both refunds; status becomes Partially refunded, then Refunded; refund emails sent once each. |
| 3.4 | Cancel an unpaid or unshipped order.                                                  | Stock and discount use returned; cancellation email sent.                                                  |
| 3.5 | Refund a card order from the **Stripe Dashboard**.                                    | The webhook records it in VVRUE within a minute; no double refund.                                         |
| 3.6 | Admin → Notifications.                                                                | All emails delivered (Resend webhook status); a failed one can be retried; no duplicates.                  |

## 4. Catalogue, inventory, content (admin)

| #   | Step                                                                                                         | Expected                                                                                        |
| --- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| 4.1 | Create a product with two colours × three sizes, upload images (Media Library), save as draft, then publish. | Draft hidden from the store; published product appears in shop, collection, search and sitemap. |
| 4.2 | Edit its price and a variant's stock; set one size to 0.                                                     | Store shows the new price immediately; that size shows sold out.                                |
| 4.3 | Inventory: adjust stock with a reason.                                                                       | Ledger entry with who, why and when; available stock updates.                                   |
| 4.4 | Create a discount (percentage, usage limit 1) and use it twice.                                              | Second use refused.                                                                             |
| 4.5 | Content: edit a page, preview it, then publish; edit the homepage and navigation.                            | Preview shows the draft only to the admin; the public site updates after publish.               |
| 4.6 | Archive the test product.                                                                                    | Gone from the store; past orders still show it.                                                 |

## 5. Reviews, wishlist, newsletter

| #   | Step                                                                                 | Expected                                                                                                    |
| --- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| 5.1 | After delivery (3.2), wait for the review invitation email (or check Notifications). | Email links to `/reviews/write?token=…`; the form submits with rating, text and photo.                      |
| 5.2 | Reuse the same link.                                                                 | Refused (single use).                                                                                       |
| 5.3 | Admin → Reviews: approve one, reject one.                                            | Only the approved one appears, marked **Verified purchase**; the rating summary updates.                    |
| 5.4 | Sign up to the newsletter with consent; confirm via email; unsubscribe via the link. | Pending → confirmed → unsubscribed in Admin → Subscribers; no email without consent; buyers not auto-added. |

## 6. Security and access

| #   | Step                                                      | Expected                                                                                 |
| --- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 6.1 | Open `/admin/dashboard` in a private window.              | Redirects to sign-in.                                                                    |
| 6.2 | Sign in with a wrong password 6 times.                    | Rate limited with a wait time; Audit Logs shows the attempts (no passwords).             |
| 6.3 | Sign in, then sign out; press Back.                       | Signed out; admin pages not shown from cache.                                            |
| 6.4 | `curl -I https://<domain>/`                               | `content-security-policy`, `strict-transport-security`, `x-frame-options: DENY` present. |
| 6.5 | `curl https://<domain>/api/admin/subscribers/export`      | 401.                                                                                     |
| 6.6 | `curl https://<domain>/api/cron/release-expired`          | 401 (needs the cron secret).                                                             |
| 6.7 | View page source on the home, product and checkout pages. | No secret keys (`sk_`, `whsec_`, `re_`, the database URL); only `pk_` publishable keys.  |

## 7. Operations

| #   | Step                                                                                | Expected                                                             |
| --- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| 7.1 | `/api/health`                                                                       | `200 {"status":"ok"}`.                                               |
| 7.2 | Trigger a test alert at the monitoring receiver.                                    | Alert reaches the on-call channel.                                   |
| 7.3 | Vercel → Logs                                                                       | JSON entries; no email addresses or secrets visible.                 |
| 7.4 | Rollback rehearsal: Instant Rollback to the previous deployment, then promote back. | Site serves the old build, then the new one; health 200 throughout.  |
| 7.5 | Lighthouse (mobile) on home, product and checkout.                                  | Performance ≥ 85, Accessibility ≥ 95, Best practices ≥ 95, SEO ≥ 95. |

## Smoke test after every deploy

Five minutes, on production:

1. `/api/health` returns 200; the home page and one product page load.
2. Add to bag, then reach the checkout **Payment** step. Don't pay in live mode.
3. Admin sign-in works; Dashboard shows no new attention flags; Notifications shows no new failures.
4. The latest cron run returned 200; no new errors in the monitoring channel.

## Sign-off

| Area                 | Tester | Date | Result | Notes |
| -------------------- | ------ | ---- | ------ | ----- |
| Storefront           |        |      |        |       |
| Checkout & payment   |        |      |        |       |
| Orders & refunds     |        |      |        |       |
| Catalogue & content  |        |      |        |       |
| Reviews & newsletter |        |      |        |       |
| Security             |        |      |        |       |
| Operations           |        |      |        |       |
