import { expect, test, type Page } from "@playwright/test";

import { signInAsAdmin } from "./admin-helpers";

// Admin pages are dynamic and these flows save and publish several times.
test.describe.configure({ timeout: 120_000 });

const stamp = () => `${test.info().project.name}-${Date.now().toString(36)}`;

async function publish(page: Page) {
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText(/^Published\./)).toBeVisible();
}

test.describe("content", () => {
  test("footer copy: draft, preview on the store, publish, and restore", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "Publishes live content; run once");
    test.slow();
    const tagline = `Made to fade ${stamp()}`;
    await signInAsAdmin(page, "/admin/content/footer");
    const field = page.getByLabel("Tagline");
    await expect(field).not.toHaveValue("");
    const original = await field.inputValue();

    await field.fill(tagline);
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByRole("status").filter({ hasText: /Draft saved/ })).toBeVisible();

    // The live store is unchanged…
    await page.goto("/");
    await expect(page.getByRole("contentinfo")).toContainText(original);
    // …while the admin preview shows the draft.
    await page.goto("/api/admin/preview?path=/");
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("contentinfo")).toContainText(tagline);
    await expect(page.getByText("Previewing unpublished changes.")).toBeVisible();
    await page.getByRole("link", { name: "Exit preview" }).click();
    await expect(page.getByText("Previewing unpublished changes.")).toHaveCount(0);
    await expect(page.getByRole("contentinfo")).toContainText(original);

    await page.goto("/admin/content/footer");
    await expect(page.getByLabel("Tagline")).toHaveValue(tagline);
    await publish(page);
    await page.goto("/");
    await expect(page.getByRole("contentinfo")).toContainText(tagline);

    // Put the original back through History → restore → publish.
    await page.goto("/admin/content/footer");
    await page.getByRole("button", { name: "History" }).click();
    const versions = page.getByRole("list", { name: "Versions" });
    await expect(versions.getByRole("listitem").first()).toBeVisible();
    await versions.getByRole("listitem").nth(1).getByRole("button", { name: "Restore" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Load into draft" }).click();
    await expect(page.getByLabel("Tagline")).toHaveValue(original);
    await publish(page);
    await page.goto("/");
    await expect(page.getByRole("contentinfo")).toContainText(original);
  });

  test("homepage editor validates sections and discards a draft", async ({ page, isMobile }) => {
    test.skip(isMobile, "Desktop editor");
    await signInAsAdmin(page, "/admin/content/homepage");
    const sections = page.getByRole("list", { name: "Homepage sections" });
    await expect(sections.getByRole("listitem").first()).toBeVisible();
    const count = await sections.getByRole("listitem").count();

    await page.getByLabel("New section").selectOption("HERO");
    await page.getByRole("button", { name: "Add section" }).click();
    await expect(sections.getByRole("listitem")).toHaveCount(count + 1);
    const added = sections.getByRole("listitem").last();
    await added.getByRole("button", { name: /Hero/ }).first().click();
    await added.getByLabel("Headline", { exact: true }).fill("");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("A hero needs a headline")).toBeVisible();

    await page.getByRole("button", { name: "Discard" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Discard" }).click();
    await expect(sections.getByRole("listitem")).toHaveCount(count);
  });

  test("a page draft shows only in preview", async ({ page, isMobile }) => {
    test.skip(isMobile, "Desktop editor");
    const question = `Do you restock? ${stamp()}`;
    await signInAsAdmin(page, "/admin/content/pages");
    await page.getByRole("link", { name: "FAQs", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/content\/pages\/[^/]+$/);
    // Add an FAQ block to the draft (the page may only have text blocks).
    await page.getByLabel("New block").selectOption("faq");
    await page.getByRole("button", { name: "Add block" }).click();
    const questions = page.getByRole("list", { name: "Questions" }).last().getByRole("listitem");
    await questions.last().getByRole("textbox", { name: "Question", exact: true }).fill(question);
    await questions
      .last()
      .getByRole("textbox", { name: "Answer", exact: true })
      .fill("Yes, every season.");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByRole("status").filter({ hasText: /Draft saved/ })).toBeVisible();

    await page.goto("/pages/faq");
    await expect(page.getByText(question)).toHaveCount(0);
    await page.goto("/api/admin/preview?path=/pages/faq");
    await expect(page.getByText(question)).toBeVisible();
    await page.getByRole("link", { name: "Exit preview" }).click();

    await page.goto("/admin/content/pages");
    await page.getByRole("link", { name: "FAQs", exact: true }).click();
    await page.getByRole("button", { name: "Discard" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Discard" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Live version" })).toBeVisible();
  });

  test("content overview lists every document and page", async ({ page }) => {
    await signInAsAdmin(page, "/admin/content");
    for (const name of ["Homepage", "Navigation", "Announcement bar", "Footer", "Pages"]) {
      await expect(page.getByRole("link", { name: new RegExp(`^${name}`) }).first()).toBeVisible();
    }
  });
});

test.describe("discounts", () => {
  test("create a code, use it in the bag, then delete it", async ({ page, isMobile }) => {
    test.skip(isMobile, "Desktop form flow");
    test.slow();
    const code = `E2E${Date.now().toString(36).toUpperCase()}`;
    await signInAsAdmin(page, "/admin/discounts/codes/new");
    await page.getByRole("textbox", { name: "Code", exact: true }).fill(code);
    await page.getByLabel("Percentage off").fill("15");
    await page.getByRole("button", { name: "Create code" }).click();
    await expect(page).toHaveURL(/\/admin\/discounts\/codes\/[^/]+$/);

    await page.goto("/products/everyday-regular-tee?color=faded-navy&size=M");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Add to bag" }).first().click();
    await expect(page.getByRole("dialog", { name: /Bag/ })).toBeVisible();
    await page.goto("/cart");
    await page.getByLabel("Discount code").fill(code.toLowerCase());
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByText(`Discount (${code})`)).toBeVisible();
    await expect(page.getByText(/with your code/).first()).toBeVisible();
    await page.getByRole("button", { name: `Remove discount code ${code}` }).click();

    await page.goto("/admin/discounts");
    await page.getByRole("button", { name: `Delete ${code}` }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await expect(page.getByText(`${code} deleted`)).toBeVisible();
  });

  test("validates a sale and shows the stacking rules", async ({ page }) => {
    await signInAsAdmin(page, "/admin/discounts/sales/new");
    await page.getByRole("button", { name: "Create sale" }).click();
    await expect(page.getByText("Name the sale")).toBeVisible();
    await page.goto("/admin/discounts?tab=sales");
    await page.getByText("How discounts combine").click();
    await expect(page.getByText(/One discount code per order/)).toBeVisible();
  });
});

test.describe("settings", () => {
  test("saves a section and shows payment keys without secrets", async ({ page, isMobile }) => {
    test.skip(isMobile, "Changes shared settings; run once");
    await signInAsAdmin(page, "/admin/settings?tab=inventory");
    const field = page.getByLabel("Default alert level");
    const original = await field.inputValue();
    await field.fill(String(Number(original) + 1));
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Settings saved")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Default alert level")).toHaveValue(String(Number(original) + 1));
    await page.getByLabel("Default alert level").fill(original);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Settings saved")).toBeVisible();

    await page.goto("/admin/settings?tab=payments");
    const keys = page.getByRole("list", { name: "Gateway keys" });
    await expect(keys).toContainText(/Stripe/);
    await expect(keys).not.toContainText(/sk_|whsec_/);

    await page.goto("/admin/settings?tab=shipping");
    await page.getByLabel("Fee", { exact: true }).first().fill("abc");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("button", { name: "Save", exact: true })).toBeEnabled();
    await expect(page.getByText("Settings saved")).toHaveCount(0);
  });

  test("settings tabs render on every screen size", async ({ page }) => {
    await signInAsAdmin(page, "/admin/settings");
    await expect(page.getByLabel("Store name")).toBeVisible();
    await expect(page.getByRole("button", { name: /Change to/ })).toBeDisabled();
    await page.goto("/admin/settings?tab=announcements");
    await expect(page.getByRole("link", { name: "Edit announcement messages" })).toBeVisible();
  });
});
