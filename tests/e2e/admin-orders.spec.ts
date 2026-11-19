import { expect, test, type Page } from "@playwright/test";

import { signInAsAdmin } from "./admin-helpers";
import { buyWithPayPal } from "./shopper-helpers";

/**
 * Order management end to end: a real paid order (checkout + PayPal at the
 * mock) worked through the admin: processing → packed → shipment → shipped
 * → delivered, notes, exports, packing slip; and cancel-with-refund.
 */

const suffix = (isMobile: boolean) => `${isMobile ? "m" : "d"}-${Date.now()}`;

async function confirm(admin: Page, trigger: string | RegExp) {
  await admin.getByRole("button", { name: trigger }).first().click();
  const dialog = admin.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  return dialog;
}

async function openOrder(admin: Page, email: string) {
  await admin.goto(`/admin/orders?q=${encodeURIComponent(email)}`);
  await admin
    .getByRole("link", { name: /^VV-\d+/ })
    .filter({ visible: true })
    .first()
    .click();
  await expect(admin.getByRole("heading", { name: /^VV-\d+$/ })).toBeVisible();
  return new URL(admin.url()).pathname.split("/").at(-1)!;
}

test.describe("admin order management", () => {
  test("fulfils a paid order from processing to delivered", async ({
    page,
    request,
    browser,
    isMobile,
  }) => {
    test.skip(isMobile, "Desktop workflow; the mobile layout is covered below");
    test.slow();
    const email = `e2e-fulfil-${suffix(isMobile)}@example.com`;
    await buyWithPayPal(page, request, email);

    const context = await browser.newContext();
    const admin = await context.newPage();
    await signInAsAdmin(admin, "/admin/orders");
    const id = await openOrder(admin, email);
    const fulfilment = admin.getByRole("region", { name: "Fulfilment" });
    await expect(fulfilment.getByText(/can't be marked paid by hand/)).toHaveCount(0);
    await expect(
      admin.getByText("Payment received").or(admin.getByText("Paid").first()),
    ).toBeVisible();

    let dialog = await confirm(admin, "Mark as processing");
    await dialog.getByRole("button", { name: "Mark as processing" }).click();
    await expect(admin.getByText("Marked as processing")).toBeVisible();

    dialog = await confirm(admin, "Mark as packed");
    await dialog.getByRole("button", { name: "Mark as packed" }).click();
    await expect(admin.getByText("Marked as packed")).toBeVisible();

    // Shipment: carrier, tracking number, and the carrier's tracking link by default.
    const tracking = `1ZE2E${Date.now()}`;
    await fulfilment.getByLabel("Carrier").selectOption("ups");
    await fulfilment.getByLabel("Tracking number").fill(tracking);
    await expect(fulfilment.getByLabel(/Tracking link/)).toHaveAttribute(
      "placeholder",
      `https://www.ups.com/track?tracknum=${tracking}`,
    );
    dialog = await confirm(admin, "Create shipment");
    await expect(dialog.getByText(/tracking notification/)).toBeVisible();
    await dialog.getByRole("button", { name: "Create shipment" }).click();
    await expect(admin.getByText(/Shipment created/)).toBeVisible();
    const shipments = admin.getByRole("region", { name: "Shipments" });
    await expect(shipments.getByRole("link", { name: new RegExp(tracking) })).toHaveAttribute(
      "href",
      `https://www.ups.com/track?tracknum=${tracking}`,
    );

    dialog = await confirm(admin, "Mark as shipped");
    await dialog.getByRole("button", { name: "Mark as shipped" }).click();
    await expect(admin.getByText("Marked as shipped")).toBeVisible();

    // Notes and the timeline (the shipping email goes out when the order is marked shipped).
    await admin.getByLabel(/Add a note/).fill("Packed with tissue paper");
    await admin.getByRole("button", { name: "Add note" }).click();
    await expect(admin.getByText("Note added")).toBeVisible();
    const timeline = admin.getByRole("region", { name: "Timeline" });
    await expect(timeline.getByText("Packed with tissue paper")).toBeVisible();
    await expect(timeline.getByText(/Tracking notification: done/)).toBeVisible();
    await expect(timeline.getByText("Fulfillment: Packed → Shipped")).toBeVisible();

    // The list shows the shipping status and tracking number.
    await admin.goto(`/admin/orders?q=${encodeURIComponent(email)}`);
    await expect(admin.getByRole("link", { name: new RegExp(tracking) }).first()).toBeVisible();

    // Exports (list with filters, and this order's lines).
    const list = await admin.request.get(`/api/admin/orders/export?q=${encodeURIComponent(email)}`);
    expect(list.headers()["content-type"]).toMatch(/text\/csv/);
    const listCsv = await list.text();
    expect(listCsv).toContain(tracking);
    expect(listCsv).toContain(email);
    const single = await admin.request.get(`/api/admin/orders/${id}/export`);
    expect(await single.text()).toContain("DEMO-ERT-FN-M");

    // Packing slip: items and address, no prices.
    await admin.goto(`/admin/print/orders/${id}`);
    await expect(admin.getByRole("heading", { name: "Packing slip" })).toBeVisible();
    await expect(admin.getByText("DEMO-ERT-FN-M")).toBeVisible();
    await expect(admin.getByText(tracking)).toBeVisible();
    await expect(admin.locator("main").getByText("$")).toHaveCount(0);

    await admin.goto(`/admin/orders/${id}`);
    dialog = await confirm(admin, "Mark as delivered");
    await dialog.getByRole("button", { name: "Mark as delivered" }).click();
    await expect(admin.getByText("Marked as delivered")).toBeVisible();
    await expect(
      admin
        .getByRole("region", { name: "Shipments" })
        .locator('[data-shipment-status="DELIVERED"]'),
    ).toBeVisible();
    await expect(admin.getByRole("button", { name: "Cancel order" })).toHaveCount(0);
    await context.close();
  });

  test("cancels a paid order and refunds it through the provider", async ({
    page,
    request,
    browser,
    isMobile,
  }) => {
    test.slow();
    const email = `e2e-cancel-${suffix(isMobile)}@example.com`;
    await buyWithPayPal(page, request, email);

    const context = await browser.newContext({
      viewport: page.viewportSize() ?? undefined,
      isMobile,
      hasTouch: isMobile,
    });
    const admin = await context.newPage();
    await signInAsAdmin(admin, "/admin/orders");
    await openOrder(admin, email);
    // No sideways scrolling on the order screen.
    expect(
      await admin.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
    ).toBe(true);

    const dialog = await confirm(admin, "Cancel order");
    await dialog.getByLabel("Reason").fill("Customer asked to cancel");
    await expect(
      dialog.getByRole("checkbox", { name: /Refund \$\d+\.\d\d through PayPal/ }),
    ).toBeChecked();
    await dialog.getByRole("button", { name: "Cancel order" }).click();
    await expect(
      admin.getByText(/Order cancelled and \$\d+\.\d\d refunded \(succeeded\)/),
    ).toBeVisible();

    await expect(admin.getByText("Cancelled", { exact: true }).first()).toBeVisible();
    const refunds = admin.getByRole("region", { name: "Refunds" });
    await expect(refunds.getByText(/Order cancelled: Customer asked to cancel/)).toBeVisible();
    await expect(admin.getByRole("button", { name: "Mark as processing" })).toHaveCount(0);
    await context.close();
  });
});
