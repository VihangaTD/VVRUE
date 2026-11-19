import { expect, test, type APIRequestContext } from "@playwright/test";

import { E2E_PAYPAL, MOCK_PAYPAL_URL } from "./admin-credentials";
import { signInAsAdmin } from "./admin-helpers";
import {
  approveInPayPal,
  blockThirdPartyScripts,
  storefrontPost,
  toPaymentStep,
} from "./shopper-helpers";

/**
 * PayPal on the same /checkout page as cards. The PayPal JS SDK and Stripe.js
 * are third-party scripts the suite doesn't load; the buyer's approval in
 * PayPal is simulated at the mock API, and everything VVRUE does (creating the
 * PayPal order, verifying and capturing it, webhooks, refunds) runs for real.
 */

function deliverPayPalWebhook(
  request: APIRequestContext,
  event: Record<string, unknown>,
  signature: string = E2E_PAYPAL.validSignature,
) {
  return request.post("/api/webhooks/paypal", {
    data: event,
    headers: {
      "paypal-auth-algo": "SHA256withRSA",
      "paypal-cert-url": "https://api.sandbox.paypal.com/v1/notifications/certs/CERT-e2e",
      "paypal-transmission-id": `e2e-${Date.now()}`,
      "paypal-transmission-sig": signature,
      "paypal-transmission-time": new Date().toISOString(),
    },
  });
}

const suffix = (isMobile: boolean) => `${isMobile ? "m" : "d"}-${Date.now()}`;

test.describe("PayPal checkout", () => {
  test("card and PayPal are two methods in one checkout", async ({ page, isMobile }) => {
    await blockThirdPartyScripts(page);
    await toPaymentStep(page, `e2e-pp-methods-${suffix(isMobile)}@example.com`);

    const methods = page.getByRole("group", { name: "Payment method" });
    const card = methods.getByRole("radio", { name: /Credit \/ Debit Card/ });
    const paypal = methods.getByRole("radio", { name: /PayPal/ });
    await expect(card).toBeChecked();
    await expect(page.getByText(/Card payments couldn't load/)).toBeVisible();

    await paypal.check();
    await expect(paypal).toBeChecked();
    // The SDK is blocked here, so the PayPal area says so instead of hanging.
    await expect(page.getByText(/PayPal couldn't load/)).toBeVisible();
    await expect(page.getByText(/VVRUE never sees your PayPal login/)).toBeVisible();
    // No PayPal credential fields of our own, ever.
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
    await expect(page).toHaveURL(/\/checkout$/);

    // Keyboard users can switch back.
    await card.focus();
    await page.keyboard.press("Space");
    await expect(card).toBeChecked();
    await expect(page.getByText(/Card payments couldn't load/)).toBeVisible();
  });

  test("captures on the server only after PayPal approval, once", async ({
    page,
    request,
    isMobile,
  }) => {
    test.slow();
    await blockThirdPartyScripts(page);
    const email = `e2e-pp-pay-${suffix(isMobile)}@example.com`;
    const orderToken = await toPaymentStep(page, email);

    // Cross-site and foreign requests are refused.
    expect(
      (
        await storefrontPost(
          page,
          "/api/payments/paypal/create-order",
          { orderToken },
          "https://evil.example",
        )
      ).status(),
    ).toBe(403);
    expect(
      (
        await request.post("/api/payments/paypal/create-order", {
          data: { orderToken },
          headers: { origin: new URL(page.url()).origin },
        })
      ).status(),
    ).toBe(404);

    // createOrder: the server prices the PayPal order from the database.
    const created = await storefrontPost(page, "/api/payments/paypal/create-order", {
      orderToken,
      amount: "0.01",
    });
    expect(created.status()).toBe(200);
    const { orderId } = (await created.json()) as { orderId: string };
    const remote = (await (
      await request.get(`${MOCK_PAYPAL_URL}/__test/orders/${orderId}`)
    ).json()) as {
      purchase_units: Array<{
        custom_id: string;
        amount: { currency_code: string; value: string };
      }>;
    };
    // The client's "0.01" was ignored: the total is the order's own.
    expect(remote.purchase_units[0]!.amount.currency_code).toBe("USD");
    expect(Number(remote.purchase_units[0]!.amount.value)).toBeGreaterThan(1);
    expect(remote.purchase_units[0]!.custom_id).toBeTruthy();

    // onApprove before the buyer actually approved: nothing is captured.
    const early = await storefrontPost(page, "/api/payments/paypal/capture-order", {
      orderToken,
      orderId,
    });
    expect(early.status()).toBe(409);

    await approveInPayPal(request, orderId);
    const captured = await storefrontPost(page, "/api/payments/paypal/capture-order", {
      orderToken,
      orderId,
    });
    expect(captured.status()).toBe(200);
    const result = (await captured.json()) as { status: string; redirectTo: string };
    expect(result).toEqual({ status: "COMPLETED", redirectTo: `/orders/${orderToken}` });
    // A duplicate callback is safe.
    const duplicate = await storefrontPost(page, "/api/payments/paypal/capture-order", {
      orderToken,
      orderId,
    });
    expect(duplicate.status()).toBe(200);

    await page.goto(result.redirectTo);
    await expect(page.getByRole("heading", { name: "Thank you" })).toBeVisible();
    await expect(page.getByText("Payment received")).toBeVisible();

    // PayPal's webhook for the same capture: verified, processed once, retries acknowledged.
    const event = {
      id: `WH-E2E-${suffix(isMobile)}`,
      event_type: "CHECKOUT.ORDER.APPROVED",
      resource: { id: orderId, status: "APPROVED" },
    };
    expect((await deliverPayPalWebhook(request, event, "forged")).status()).toBe(400);
    expect((await deliverPayPalWebhook(request, event)).status()).toBe(200);
    expect(await (await deliverPayPalWebhook(request, event)).json()).toMatchObject({
      duplicate: true,
    });

    await page.goto("/checkout");
    await expect(page.getByRole("heading", { name: "Your bag is empty" })).toBeVisible();
  });

  test("the redirect fallback returns to the order page and confirms there", async ({
    page,
    request,
    isMobile,
  }) => {
    await blockThirdPartyScripts(page);
    const orderToken = await toPaymentStep(page, `e2e-pp-redirect-${suffix(isMobile)}@example.com`);
    const created = await storefrontPost(page, "/api/payments/paypal/create-order", {
      orderToken,
    });
    const { orderId } = (await created.json()) as { orderId: string };
    await approveInPayPal(request, orderId);

    // PayPal sends the buyer back to return_url with ?token=<PayPal order id>&PayerID=…
    await page.goto(`/orders/${orderToken}?token=${orderId}&PayerID=E2EPAYER`);
    await expect(page.getByRole("heading", { name: "Thank you" })).toBeVisible();
    // Reloading the return URL doesn't capture again.
    await page.reload();
    await expect(page.getByRole("heading", { name: "Thank you" })).toBeVisible();
  });

  test("cancelling in PayPal comes back to the same checkout with the hold intact", async ({
    page,
    isMobile,
  }) => {
    await blockThirdPartyScripts(page);
    await toPaymentStep(page, `e2e-pp-cancel-${suffix(isMobile)}@example.com`);
    await page.goto("/checkout?paypal=cancelled");
    await expect(page.getByRole("heading", { name: "Payment" })).toBeVisible();
    await expect(page.getByText(/You cancelled in PayPal, so nothing was charged/)).toBeVisible();
    await expect(page.getByRole("radio", { name: /PayPal/ })).toBeChecked();
    await expect(page.getByRole("timer")).toHaveText(/^\d\d:\d\d$/);
  });

  test("admins see PayPal ids and refund part of a PayPal payment", async ({
    page,
    request,
    browser,
    isMobile,
  }) => {
    test.slow();
    await blockThirdPartyScripts(page);
    const email = `e2e-pp-refund-${suffix(isMobile)}@example.com`;
    const orderToken = await toPaymentStep(page, email);
    const { orderId } = (await (
      await storefrontPost(page, "/api/payments/paypal/create-order", { orderToken })
    ).json()) as { orderId: string };
    await approveInPayPal(request, orderId);
    expect(
      (
        await storefrontPost(page, "/api/payments/paypal/capture-order", { orderToken, orderId })
      ).status(),
    ).toBe(200);

    const context = await browser.newContext({ viewport: page.viewportSize() ?? undefined });
    const admin = await context.newPage();
    await signInAsAdmin(admin, `/admin/orders?q=${encodeURIComponent(email)}`);
    await admin
      .getByRole("link", { name: /^VV-\d+/ })
      .filter({ visible: true })
      .first()
      .click();
    await expect(admin.getByRole("heading", { name: /^VV-\d+$/ })).toBeVisible();
    const payment = admin.locator('[data-payment-provider="PAYPAL"]');
    await expect(payment.getByText("PayPal order ID")).toBeVisible();
    await expect(payment.getByText(orderId)).toBeVisible();
    await expect(payment.getByText("PayPal capture ID")).toBeVisible();
    await expect(payment.getByText("Completed", { exact: true })).toBeVisible();

    await admin.getByLabel(/^Amount/).fill("5.00");
    await admin.getByLabel(/^Reason/).fill("E2E partial refund");
    await admin.getByRole("button", { name: /^Refund \$5\.00/ }).click();
    await admin.getByRole("alertdialog").getByRole("button", { name: "Refund" }).click();
    await expect(admin.getByText("Refunded $5.00")).toBeVisible();
    await expect(payment.getByText("Partially refunded", { exact: true })).toBeVisible();
    await expect(
      admin.getByRole("region", { name: "Refunds" }).getByText("E2E partial refund"),
    ).toBeVisible();
    await context.close();
  });
});
