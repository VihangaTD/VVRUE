import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import { MOCK_RESEND_URL } from "./admin-credentials";
import { signInAsAdmin } from "./admin-helpers";
import { buyWithPayPal } from "./shopper-helpers";

/**
 * Engagement features end to end: wishlist (pruning, move to bag),
 * newsletter consent and the subscriber list, and a verified review from the
 * emailed invitation link (with a photo) through moderation to the product page.
 */

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

async function confirmIn(admin: Page, trigger: string) {
  await admin.getByRole("button", { name: trigger }).first().click();
  await admin.getByRole("alertdialog").getByRole("button", { name: trigger }).click();
}

async function inbox(request: APIRequestContext, to: string) {
  const response = await request.get(
    `${MOCK_RESEND_URL}/__test/emails?to=${encodeURIComponent(to)}`,
  );
  return ((await response.json()) as { data: Array<{ subject: string; html: string }> }).data;
}

test.describe("wishlist", () => {
  test("drops removed products and moves an item to the bag", async ({ page }) => {
    await page.goto("/products/everyday-regular-tee?color=faded-navy&size=M");
    await page.waitForLoadState("networkidle");
    await page
      .getByRole("button", { name: /^Save .* to wishlist$/ })
      .first()
      .click();
    // A product saved earlier on this device that has since been deleted.
    await page.evaluate(() => {
      const saved = JSON.parse(
        localStorage.getItem("vv-wishlist") ?? '{"state":{"ids":[]},"version":1}',
      );
      saved.state.ids = ["deletedproduct00001", ...saved.state.ids];
      localStorage.setItem("vv-wishlist", JSON.stringify(saved));
    });

    await page.goto("/wishlist");
    await expect(
      page.getByText(/1 saved piece is no longer available and was removed/),
    ).toBeVisible();
    const item = page.locator('[data-wishlist-item="everyday-regular-tee"]');
    await expect(item).toBeVisible();
    const size = item.getByLabel(/Choose a size for/);
    const option = size.locator("option", { hasText: "Faded Navy / M" });
    await size.selectOption((await option.getAttribute("value")) ?? "");
    await item.getByRole("button", { name: /^Move to bag/ }).click();
    await expect(page.getByRole("dialog", { name: /Bag/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("heading", { name: "Nothing saved yet" })).toBeVisible();
    // The removed id is gone from storage too.
    expect(await page.evaluate(() => localStorage.getItem("vv-wishlist"))).not.toContain(
      "deletedproduct00001",
    );
  });
});

test.describe("newsletter", () => {
  test("needs explicit consent, then appears in the admin subscriber list and export", async ({
    page,
    browser,
    request,
    isMobile,
  }) => {
    const email = `e2e-consent-${isMobile ? "m" : "d"}-${Date.now()}@example.com`;
    await page.goto("/");
    const newsletter = page.getByRole("region", { name: "Join the underground" });
    await newsletter.getByLabel("Email address").fill(email);
    await newsletter.getByRole("button", { name: "Join" }).click();
    await expect(newsletter.getByRole("alert")).toContainText("Tick the box");
    // The typed email survives the error.
    await expect(newsletter.getByLabel("Email address")).toHaveValue(email);
    await expect(newsletter.getByRole("link", { name: "Privacy policy" })).toHaveAttribute(
      "href",
      "/pages/privacy",
    );
    await newsletter.getByRole("checkbox").check();
    await newsletter.getByRole("button", { name: "Join" }).click();
    await expect(newsletter.getByRole("status")).toContainText("check your inbox");
    expect((await inbox(request, email))[0]?.subject).toMatch(/^Confirm your .+ subscription$/);

    if (isMobile) return;
    const context = await browser.newContext();
    const admin = await context.newPage();
    await signInAsAdmin(admin, `/admin/subscribers?q=${encodeURIComponent(email)}`);
    const row = admin.getByRole("row", { name: new RegExp(email.replace(/[.]/g, "\\.")) });
    await expect(row).toContainText("Awaiting confirmation");
    await expect(row).toContainText("newsletter-v1");
    const csv = await admin.request.get(
      `/api/admin/subscribers/export?q=${encodeURIComponent(email)}`,
    );
    expect(await csv.text()).toContain(`${email},PENDING,homepage`);
    await context.close();
  });
});

test.describe("verified reviews", () => {
  test("invitation link → review with photo → moderation → product page", async ({
    page,
    request,
    browser,
    isMobile,
  }) => {
    test.skip(isMobile, "Admin workflow runs on desktop");
    test.slow();
    const context = await browser.newContext();
    const admin = await context.newPage();

    // Send invitations right after delivery for this test (restored at the end).
    await signInAsAdmin(admin, "/admin/settings?tab=reviews");
    const delay = admin.getByLabel("Days after delivery");
    // Restore what was there (the default 7 if an interrupted run left it at 0).
    const original = (await delay.inputValue()) || "7";
    const restore = original === "0" ? "7" : original;
    await delay.fill("0");
    await admin.getByRole("button", { name: "Save", exact: true }).click();
    await expect(admin.getByText(/^(Settings saved|No changes to save)$/)).toBeVisible();

    try {
      const email = `e2e-review-${Date.now()}@example.com`;
      await buyWithPayPal(page, request, email);
      await admin.goto(`/admin/orders?q=${encodeURIComponent(email)}`);
      await admin
        .getByRole("link", { name: /^VV-\d+/ })
        .filter({ visible: true })
        .first()
        .click();
      await confirmIn(admin, "Mark as processing");
      await expect(admin.getByText("Marked as processing")).toBeVisible();
      await confirmIn(admin, "Mark as packed");
      await expect(admin.getByText("Marked as packed")).toBeVisible();
      const fulfilment = admin.getByRole("region", { name: "Fulfilment" });
      await fulfilment.getByLabel("Carrier").selectOption("ups");
      await fulfilment.getByLabel("Tracking number").fill(`1ZREVIEW${Date.now()}`);
      await confirmIn(admin, "Create shipment");
      await expect(admin.getByText(/Shipment created/)).toBeVisible();
      await confirmIn(admin, "Mark as shipped");
      await expect(admin.getByText("Marked as shipped")).toBeVisible();
      await confirmIn(admin, "Mark as delivered");
      await expect(admin.getByText("Marked as delivered")).toBeVisible();

      // The invitation email carries one single-use link per product.
      let link = "";
      await expect(async () => {
        const invite = (await inbox(request, email)).find((sent) =>
          /How's the fit/.test(sent.subject),
        );
        expect(invite).toBeTruthy();
        link = invite!.html
          .match(/href="([^"]*\/reviews\/write\?token=[^"]+)"/)![1]!
          .replace(/&amp;/g, "&");
      }).toPass({ timeout: 15_000 });
      const path = new URL(link).pathname + new URL(link).search;

      await page.goto(path);
      await expect(page.getByText(/Verified purchase/)).toBeVisible();
      await page.locator('input[type="file"]').setInputFiles({
        name: "fit.png",
        mimeType: "image/png",
        buffer: PNG_1X1,
      });
      await expect(page.getByRole("img", { name: "Your photo 1" })).toBeVisible();
      const title = `Perfect weight ${Date.now()}`;
      await page.getByRole("radio", { name: "5 stars" }).check();
      await page.getByLabel("Title").fill(title);
      await page
        .getByLabel("Your review", { exact: true })
        .fill("Heavy cotton, soft hand feel, and the fade looks great.");
      await page.locator("label", { hasText: "True to size" }).click();
      await page.getByRole("button", { name: "Submit review" }).click();
      await expect(page.getByRole("status")).toContainText("once we've had a quick look");

      // Single use: the link can't be used again.
      await page.goto(path);
      await expect(page.getByText(/already been used/)).toBeVisible();

      await admin.goto("/admin/reviews");
      const card = admin
        .getByRole("listitem", { name: /Review of Everyday Regular Tee/ })
        .filter({ hasText: title });
      await expect(card.getByText("Verified purchase")).toBeVisible();
      await expect(card.getByRole("img", { name: "Review photo 1" })).toBeVisible();
      await card.getByRole("button", { name: "Approve" }).click();
      await expect(admin.getByText(/Approved 1 review/)).toBeVisible();

      await page.goto("/products/everyday-regular-tee");
      const reviews = page.getByRole("region", { name: "Reviews" });
      await expect(async () => {
        await page.reload();
        await expect(reviews.getByText(title)).toBeVisible({ timeout: 2000 });
      }).toPass({ timeout: 20_000 });
      const mine = reviews.getByRole("listitem").filter({ hasText: title });
      await expect(mine.getByText("Verified purchase")).toBeVisible();
      await expect(mine.getByRole("link", { name: /Photo 1 from/ })).toBeVisible();
      await expect(mine).toContainText("Fit: True to size");

      // Filter and sort.
      await reviews.getByRole("button", { name: /^5 stars/ }).click();
      await expect(reviews.getByText(/5-star review/)).toBeVisible();
      await reviews.getByLabel("Sort").selectOption("lowest");
      await expect(reviews.getByText(title)).toBeVisible();
    } finally {
      await admin.goto("/admin/settings?tab=reviews");
      await admin.getByLabel("Days after delivery").fill(restore);
      await admin.getByRole("button", { name: "Save", exact: true }).click();
      await expect(admin.getByText(/^(Settings saved|No changes to save)$/)).toBeVisible();
      await context.close();
    }
  });
});
