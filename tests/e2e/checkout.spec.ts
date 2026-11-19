import { expect, test, type Page } from "@playwright/test";
import Stripe from "stripe";

import { E2E_STRIPE, MOCK_STRIPE_URL } from "./admin-credentials";

/** Adds a plentiful variant (stock 30) so holds created here never starve other tests. */
async function addToBag(page: Page, quantity = 1) {
  await page.goto("/products/everyday-regular-tee?color=faded-navy&size=M");
  await page.waitForLoadState("networkidle");
  const stepper = page.getByRole("group", { name: "Quantity" });
  for (let index = 1; index < quantity; index += 1) {
    await stepper.getByRole("button", { name: "Increase quantity" }).click();
  }
  await page.getByRole("button", { name: "Add to bag" }).first().click();
  await expect(page.getByRole("dialog", { name: /Bag/ })).toBeVisible();
  await page.keyboard.press("Escape");
}

async function fillCheckout(page: Page, email = "e2e-shopper@example.com") {
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Phone", { exact: true }).fill("+1 212 555 0100");
  await page.getByLabel("Country", { exact: true }).selectOption("US");
  await page.getByLabel("First name", { exact: true }).fill("Test");
  await page.getByLabel("Last name", { exact: true }).fill("Shopper");
  await page.getByLabel("Address", { exact: true }).fill("1 Test Street");
  await page.getByLabel("City", { exact: true }).fill("New York");
  await page.getByLabel("State", { exact: true }).selectOption("NY");
  await page.getByLabel("ZIP code", { exact: true }).fill("10001");
}

/** The summary lives in a collapsible panel on phones and a sidebar on desktop. */
function summary(page: Page, isMobile: boolean) {
  return isMobile
    ? page.locator("details").filter({ hasText: /order summary/i })
    : page.getByRole("complementary", { name: "Order summary" });
}

test.describe("bag page", () => {
  test("shows an empty state for a new shopper", async ({ page }) => {
    await page.goto("/cart");
    await expect(page.getByRole("heading", { name: "Your bag is empty" })).toBeVisible();
    await page.goto("/checkout");
    await expect(page.getByRole("heading", { name: "Your bag is empty" })).toBeVisible();
  });

  test("updates quantities, applies and removes discount codes, and shows totals", async ({
    page,
  }) => {
    await addToBag(page, 2);
    await page.goto("/cart");
    const line = page.getByRole("group", { name: /Quantity for Everyday Regular Tee/ });
    await expect(line).toContainText("2");
    await line.getByRole("button", { name: "Increase quantity" }).click();
    await expect(line).toContainText("3");

    await expect(page.getByText(/away from free standard shipping/)).toBeVisible();
    await expect(page.getByText("Estimated total")).toBeVisible();

    const code = page.getByLabel("Discount code");
    await code.fill("NOTACODE");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /code/i })).toBeVisible();

    await code.fill("welcome10");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByText("Discount (WELCOME10)")).toBeVisible();
    await page.getByRole("button", { name: "Remove discount code WELCOME10" }).click();
    await expect(page.getByText("Discount (WELCOME10)")).toHaveCount(0);

    await page.getByRole("button", { name: /^Remove Everyday Regular Tee/ }).click();
    await expect(page.getByRole("heading", { name: "Your bag is empty" })).toBeVisible();
  });
});

test.describe("checkout", () => {
  test("validates required details before reserving anything", async ({ page }) => {
    await addToBag(page);
    await page.goto("/checkout");
    await page.getByRole("button", { name: /Continue to payment/ }).click();
    await expect(page.getByText("Enter a valid email address")).toBeVisible();
    await expect(page.getByText("First name is required")).toBeVisible();
    await expect(page.getByLabel("Email", { exact: true })).toBeFocused();
    await expect(page).toHaveURL(/\/checkout$/);
  });

  test("quotes on the server, then reserves and moves to payment without leaving checkout", async ({
    page,
    isMobile,
  }) => {
    // Stripe.js is a third-party script; tests don't load it (the card area says so).
    await page.route("https://js.stripe.com/**", (route) => route.abort());
    await addToBag(page);
    await page.goto("/checkout");
    await fillCheckout(page);

    const panel = summary(page, isMobile);
    if (isMobile) await panel.locator("summary").click();
    // NY rate from settings, applied once the address is known.
    await expect(panel.getByText("Tax (demo rates)")).toBeVisible();

    // Methods follow the destination.
    await expect(page.getByRole("radio", { name: /Express/ })).toBeVisible();
    await page.getByLabel("Country", { exact: true }).selectOption("CA");
    await expect(page.getByRole("radio", { name: /International/ })).toBeChecked();
    await expect(page.getByRole("radio", { name: /Express/ })).toHaveCount(0);
    await page.getByLabel("Country", { exact: true }).selectOption("US");
    await page.getByLabel("State", { exact: true }).selectOption("NY");
    await page.getByRole("radio", { name: /Express/ }).check();

    await page.getByRole("button", { name: /Continue to payment/ }).click();

    // Still on the VVRUE checkout: the payment step replaces the details form.
    await expect(page.getByRole("heading", { name: "Payment" })).toBeVisible();
    await expect(page).toHaveURL(/\/checkout$/);
    await expect(page.getByRole("timer")).toHaveText(/^(29|30):\d\d$/);
    await expect(page.getByText("Express", { exact: true }).first()).toBeVisible();
    await expect(page.getByText(/Card payments couldn't load/)).toBeVisible();
    await expect(page.getByText(/never touch VVRUE's servers/)).toBeVisible();

    // Editing returns to the details with everything kept.
    await page.getByRole("button", { name: "Edit details" }).click();
    await expect(page.getByLabel("City", { exact: true })).toHaveValue("New York");
  });

  test("a confirmed card payment completes the order (return page and webhook)", async ({
    page,
    request,
    isMobile,
  }) => {
    test.slow();
    await page.route("https://js.stripe.com/**", (route) => route.abort());
    const email = `e2e-pay-${isMobile ? "m" : "d"}-${Date.now()}@example.com`;
    await addToBag(page);
    await page.goto("/checkout");
    await fillCheckout(page, email);
    await page.getByRole("button", { name: /Continue to payment/ }).click();
    await expect(page.getByRole("heading", { name: "Payment" })).toBeVisible();

    // The server opened a Checkout Session with the order's own total.
    let session: { id: string; return_url: string; amount_total: number } | null = null;
    await expect(async () => {
      const response = await request.get(
        `${MOCK_STRIPE_URL}/__test/sessions?email=${encodeURIComponent(email)}`,
      );
      expect(response.ok()).toBe(true);
      session = (await response.json()) as typeof session;
    }).toPass({ timeout: 15_000 });
    if (!session) throw new Error("No session");
    const opened: { id: string; return_url: string; amount_total: number } = session;
    expect(opened.amount_total).toBeGreaterThan(0);

    // The shopper pays (simulated at the mock), then Stripe sends the webhook.
    const paid = await request.post(`${MOCK_STRIPE_URL}/__test/sessions/${opened.id}/pay`);
    expect(paid.ok()).toBe(true);
    const event = {
      id: `evt_e2e_${Date.now()}_${isMobile ? "m" : "d"}`,
      object: "event",
      type: "checkout.session.completed",
      data: { object: await paid.json() },
    };
    const payload = JSON.stringify(event);
    const signature = new Stripe(E2E_STRIPE.secretKey).webhooks.generateTestHeaderString({
      payload,
      secret: E2E_STRIPE.webhookSecret,
    });
    const deliver = () =>
      request.post("/api/webhooks/stripe", {
        data: payload,
        headers: { "stripe-signature": signature, "content-type": "application/json" },
      });
    const first = await deliver();
    expect(first.status()).toBe(200);
    // Redelivery is acknowledged without processing twice.
    expect(await (await deliver()).json()).toMatchObject({ duplicate: true });
    // A forged signature is refused.
    const forged = await request.post("/api/webhooks/stripe", {
      data: payload,
      headers: { "stripe-signature": "t=1,v1=deadbeef", "content-type": "application/json" },
    });
    expect(forged.status()).toBe(400);

    // Coming back from Stripe shows the confirmed order.
    const returnUrl = new URL(opened.return_url.replace("{CHECKOUT_SESSION_ID}", opened.id));
    await page.goto(`${returnUrl.pathname}${returnUrl.search}`);
    await expect(page.getByRole("heading", { name: "Thank you" })).toBeVisible();
    await expect(page.getByText("Payment received")).toBeVisible();

    // The bag was converted: checkout is empty again.
    await page.goto("/checkout");
    await expect(page.getByRole("heading", { name: "Your bag is empty" })).toBeVisible();
  });

  test("order links are private and unknown tokens are not found", async ({ page }) => {
    await page.goto("/orders/not-a-real-token-1234567890");
    await expect(page.getByRole("heading", { name: "Lost in the archive" })).toBeVisible();
    const robots = page.locator('meta[name="robots"]');
    await expect(robots.first()).toHaveAttribute("content", /noindex/);
  });
});

test.describe("expiry job", () => {
  test.skip(({ isMobile }) => isMobile, "API check runs once");

  test("requires the cron secret", async ({ request }) => {
    expect((await request.get("/api/cron/release-expired")).status()).toBe(401);
    const response = await request.get("/api/cron/release-expired", {
      headers: { authorization: "Bearer e2e-cron-secret-0123456789" },
    });
    expect(response.status()).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true });
  });
});
