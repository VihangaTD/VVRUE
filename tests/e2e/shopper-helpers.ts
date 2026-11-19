import { expect, type APIRequestContext, type Page } from "@playwright/test";

import { MOCK_PAYPAL_URL } from "./admin-credentials";

/** Shared shopper steps for specs that need a real checkout (and a paid order). */

export async function blockThirdPartyScripts(page: Page) {
  await page.route("https://js.stripe.com/**", (route) => route.abort());
  await page.route(/^https:\/\/[^/]*paypal\.com\//, (route) => route.abort());
}

export async function toPaymentStep(page: Page, email: string) {
  await page.goto("/products/everyday-regular-tee?color=faded-navy&size=M");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Add to bag" }).first().click();
  await expect(page.getByRole("dialog", { name: /Bag/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.goto("/checkout");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Phone", { exact: true }).fill("+1 212 555 0100");
  await page.getByLabel("Country", { exact: true }).selectOption("US");
  await page.getByLabel("First name", { exact: true }).fill("Pay");
  await page.getByLabel("Last name", { exact: true }).fill("Pal");
  await page.getByLabel("Address", { exact: true }).fill("1 Test Street");
  await page.getByLabel("City", { exact: true }).fill("New York");
  await page.getByLabel("State", { exact: true }).selectOption("NY");
  await page.getByLabel("ZIP code", { exact: true }).fill("10001");
  await page.getByRole("button", { name: /Continue to payment/ }).click();
  await expect(page.getByRole("heading", { name: "Payment" })).toBeVisible();
  const token = await page.locator("[data-order-token]").getAttribute("data-order-token");
  if (!token) throw new Error("No order token on the payment step");
  return token;
}

/** What the SDK's createOrder/onApprove callbacks send: same-origin, with the bag cookie. */
export function storefrontPost(page: Page, path: string, data: unknown, origin?: string) {
  const base = new URL(page.url()).origin;
  return page.request.post(path, { data, headers: { origin: origin ?? base } });
}

export async function approveInPayPal(request: APIRequestContext, paypalOrderId: string) {
  const approved = await request.post(`${MOCK_PAYPAL_URL}/__test/orders/${paypalOrderId}/approve`);
  expect(approved.ok()).toBe(true);
}

/** A real paid order: checkout, PayPal approval at the mock, server-side capture. */
export async function buyWithPayPal(page: Page, request: APIRequestContext, email: string) {
  await blockThirdPartyScripts(page);
  const orderToken = await toPaymentStep(page, email);
  const created = await storefrontPost(page, "/api/payments/paypal/create-order", { orderToken });
  const { orderId } = (await created.json()) as { orderId: string };
  await approveInPayPal(request, orderId);
  const captured = await storefrontPost(page, "/api/payments/paypal/capture-order", {
    orderToken,
    orderId,
  });
  expect(captured.status()).toBe(200);
  return { orderToken, paypalOrderId: orderId };
}
