import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import { E2E_RESEND, MOCK_RESEND_URL } from "./admin-credentials";
import { signInAsAdmin } from "./admin-helpers";
import { buyWithPayPal } from "./shopper-helpers";

/**
 * Transactional email end to end, against the mock Resend API: what the
 * shopper and the store receive for a paid order, shipping, delivery, the
 * contact form, and the admin's retry of a failed notification.
 */

type SentEmail = {
  subject: string;
  html: string;
  text: string;
  reply_to: string | string[] | null;
  idempotencyKey: string | null;
};

async function inbox(request: APIRequestContext, to: string) {
  const response = await request.get(
    `${MOCK_RESEND_URL}/__test/emails?to=${encodeURIComponent(to)}`,
  );
  return ((await response.json()) as { data: SentEmail[] }).data;
}

/** Waits until an email matching the subject arrives (delivery runs right after the change). */
async function expectEmail(request: APIRequestContext, to: string, subject: RegExp) {
  let match: SentEmail | undefined;
  await expect(async () => {
    match = (await inbox(request, to)).find((email) => subject.test(email.subject));
    expect(match, `email to ${to} matching ${subject}`).toBeTruthy();
  }).toPass({ timeout: 15_000 });
  return match!;
}

async function confirmIn(admin: Page, trigger: string) {
  await admin.getByRole("button", { name: trigger }).first().click();
  const dialog = admin.getByRole("alertdialog");
  await dialog.getByRole("button", { name: trigger }).click();
}

const suffix = (isMobile: boolean) => `${isMobile ? "m" : "d"}-${Date.now()}`;

test.describe("transactional email", () => {
  test("order confirmation, store notification, shipping, and delivery emails", async ({
    page,
    request,
    browser,
    isMobile,
  }) => {
    test.skip(isMobile, "Admin workflow runs on desktop");
    test.slow();
    const email = `e2e-mail-${suffix(isMobile)}@example.com`;
    const { orderToken } = await buyWithPayPal(page, request, email);

    // Sent after the verified capture, not by the success page.
    const confirmation = await expectEmail(
      request,
      email,
      /^Your VVRUE order VV-\d{6} is confirmed$/,
    );
    expect(confirmation.html).toContain("Everyday Regular Tee");
    expect(confirmation.html).toContain("1 Test Street");
    expect(confirmation.html).toContain(`/orders/${orderToken}`);
    expect(confirmation.text).toMatch(/Total/);
    const reference = confirmation.subject.match(/VV-\d{6}/)![0];
    const storeNotice = await expectEmail(
      request,
      E2E_RESEND.adminInbox,
      new RegExp(`^New order ${reference} · \\$`),
    );
    expect(storeNotice.html).toContain("/admin/orders/");

    await page.goto(`/orders/${orderToken}`);
    await expect(page.getByText(`We've emailed a receipt to ${email}`)).toBeVisible();
    // Reloading the order page never sends another confirmation.
    await page.reload();
    expect(
      (await inbox(request, email)).filter((sent) => /is confirmed$/.test(sent.subject)),
    ).toHaveLength(1);

    const context = await browser.newContext();
    const admin = await context.newPage();
    await signInAsAdmin(admin, `/admin/orders?q=${encodeURIComponent(email)}`);
    await admin.getByRole("link", { name: reference }).filter({ visible: true }).first().click();
    await confirmIn(admin, "Mark as processing");
    await expect(admin.getByText("Marked as processing")).toBeVisible();
    await confirmIn(admin, "Mark as packed");
    await expect(admin.getByText("Marked as packed")).toBeVisible();
    const fulfilment = admin.getByRole("region", { name: "Fulfilment" });
    const tracking = `1ZMAIL${Date.now()}`;
    await fulfilment.getByLabel("Carrier").selectOption("ups");
    await fulfilment.getByLabel("Tracking number").fill(tracking);
    await confirmIn(admin, "Create shipment");
    await expect(admin.getByText(/Shipment created/)).toBeVisible();
    // Tracking is saved but the customer isn't told until the parcel is handed over.
    expect((await inbox(request, email)).some((sent) => /on its way/.test(sent.subject))).toBe(
      false,
    );

    await confirmIn(admin, "Mark as shipped");
    await expect(admin.getByText("Marked as shipped")).toBeVisible();
    const shipping = await expectEmail(request, email, /is on its way$/);
    expect(shipping.html).toContain(tracking);
    expect(shipping.html).toContain(`https://www.ups.com/track?tracknum=${tracking}`);
    expect(shipping.html).toContain("UPS");

    await confirmIn(admin, "Mark as delivered");
    await expect(admin.getByText("Marked as delivered")).toBeVisible();
    await expectEmail(request, email, /was delivered$/);

    // The order's notifications panel shows what was sent; the review invite is scheduled.
    const panel = admin.getByRole("region", { name: "Notifications" });
    await expect(panel.locator('[data-notification-type="shipment.shipped"]')).toHaveAttribute(
      "data-notification-status",
      "PROCESSED",
    );
    await expect(panel.locator('[data-notification-type="review.invitation"]')).toContainText(
      "scheduled",
    );
    await context.close();
  });

  test("the contact form saves the message and notifies the store", async ({
    page,
    request,
    isMobile,
  }) => {
    const sender = `e2e-contact-${suffix(isMobile)}@example.com`;
    await page.goto("/pages/contact");
    const form = page.getByRole("form", { name: "Send us a message" });
    const draft = "Does the heavyweight tee run large? I'm usually an M.";
    await form.getByLabel("Message").fill(draft);
    await form.getByRole("button", { name: "Send message" }).click();
    await expect(form.getByText("Enter your name")).toBeVisible();
    // A validation error never throws away what the shopper typed.
    await expect(form.getByLabel("Message")).toHaveValue(draft);

    await form.getByLabel("Name").fill("Riley Tester");
    await form.getByLabel("Email").fill(sender);
    await form.getByLabel("Topic").selectOption("Sizing & fit");
    await form.getByLabel(/Order number/).fill("VV-001042");
    await form.getByLabel("Message").fill("Does the heavyweight tee run large? I'm usually an M.");
    await form.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByRole("status")).toContainText(`we'll reply to ${sender}`);

    let notice: SentEmail | undefined;
    await expect(async () => {
      notice = (await inbox(request, E2E_RESEND.adminInbox)).find(
        (sent) =>
          sent.subject === "Contact form: Sizing & fit from Riley Tester" &&
          sent.text.includes(sender),
      );
      expect(notice).toBeTruthy();
    }).toPass({ timeout: 15_000 });
    // Replying goes straight to the shopper.
    expect([notice!.reply_to].flat()).toContain(sender);
    expect(notice!.text).toContain("run large");
  });

  test("admins see the setup, preview templates, and retry a failed notification", async ({
    page,
    request,
    isMobile,
  }) => {
    test.skip(isMobile, "Admin screen runs on desktop");
    // The store notification for this message will be rejected once by "Resend".
    await request.post(`${MOCK_RESEND_URL}/__test/fail`, {
      data: { count: 1, name: "validation_error", statusCode: 422, match: "Retry Tester" },
    });
    const sender = `e2e-retry-${Date.now()}@example.com`;
    await page.goto("/pages/contact");
    const form = page.getByRole("form", { name: "Send us a message" });
    await form.getByLabel("Name").fill("Retry Tester");
    await form.getByLabel("Email").fill(sender);
    await form.getByLabel("Topic").selectOption("Something else");
    await form.getByLabel("Message").fill("Testing the admin retry for failed notifications.");
    await form.getByRole("button", { name: "Send message" }).click();
    // The shopper's message is safe even though the email failed.
    await expect(page.getByRole("status")).toContainText("Your message is in");

    await signInAsAdmin(page, "/admin/notifications");
    await expect(page.getByText(/Sender domain: vv-e2e\.test is verified/)).toBeVisible();
    await expect(
      page.getByText(`Store notifications go to ${E2E_RESEND.adminInbox}`),
    ).toBeVisible();
    const messages = page.getByRole("region", { name: "Contact messages" });
    await expect(messages.getByText(sender)).toBeVisible();

    const attention = page.getByRole("region", { name: "Needs attention" });
    const failed = attention.locator("li", { hasText: "Mock failure: validation_error" }).first();
    await expect(failed).toBeVisible();
    await failed.getByRole("button", { name: /^Retry/ }).click();
    await expect(page.getByText(/^Done: Contact notification sent/)).toBeVisible();
    await expectEmail(
      request,
      E2E_RESEND.adminInbox,
      /^Contact form: Something else from Retry Tester$/,
    );

    const preview = await page.request.get(
      "/api/admin/emails/preview?template=shipping-confirmation",
    );
    expect(preview.headers()["content-type"]).toMatch(/text\/html/);
    expect(await preview.text()).toContain("Track your parcel");
  });
});
