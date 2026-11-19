import { readFile } from "node:fs/promises";

import { expect, test, type Page } from "@playwright/test";

import { signInAsAdmin } from "./admin-helpers";

// Admin pages are fully dynamic and these flows save several times; allow for slow machines.
test.describe.configure({ timeout: 120_000 });

/** A name unique to this run and project, so parallel projects never collide. */
const unique = (label: string) => `${label} ${test.info().project.name} ${Date.now().toString(36)}`;

const slugOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-");

async function save(page: Page, label: "Create product" | "Save product") {
  await page.getByRole("button", { name: label }).click();
  await expect(page.getByRole("status").filter({ hasText: "All changes saved" })).toBeVisible();
}

test.describe("product management", () => {
  test("create in the editor, bulk-publish, edit, archive, and delete", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "Desktop editor flow; the mobile layout is covered by the shell tests");
    test.slow();
    const name = unique("E2E Tee");
    const slug = slugOf(name);

    await signInAsAdmin(page, "/admin/products/new");
    await page.getByLabel("Name", { exact: true }).fill(name);
    await expect(page.getByLabel("URL slug")).toHaveValue(slug);
    await page.getByLabel("Short description").fill("Made by the end-to-end suite.");
    await page
      .getByLabel("Description", { exact: true })
      .fill("A product made and removed by a test.");
    await page.getByLabel("Base price").fill("38");
    await page.getByLabel("Category").selectOption({ label: "T-Shirts" });

    // Generate Black / M and L, then set per-variant stock.
    const sizes = page.getByRole("group", { name: "Sizes" });
    await page.getByLabel("Colour 1 name").fill("Black");
    for (const size of ["S", "XL"]) await sizes.getByText(size, { exact: true }).click();
    await page.getByLabel("SKU prefix").fill(`E2E-${Date.now().toString(36).toUpperCase()}`);
    await page.getByRole("button", { name: "Add 2 combinations" }).click();
    const variants = page.getByRole("list", { name: "Variants" });
    await expect(variants.getByRole("listitem")).toHaveCount(2);
    await expect(page.getByLabel("SKU, variant 1")).toHaveValue(/-BLK-M$/);
    await page.getByLabel("Stock on hand, variant 1").fill("12");
    await page.getByLabel("Stock on hand, variant 2").fill("8");

    await page.getByRole("button", { name: "Create product" }).click();
    await expect(page).toHaveURL(/\/admin\/products\/[^/]+\/edit$/);
    const editUrl = page.url();

    // Drafts aren't on the store until published (here via the bulk toolbar).
    await page.goto(`/admin/products?status=DRAFT&q=${encodeURIComponent(name)}`);
    await page
      .getByRole("checkbox", { name: `Select ${name}` })
      .filter({ visible: true })
      .check();
    const toolbar = page.getByRole("toolbar", { name: "Bulk actions" });
    await expect(toolbar.getByText("1 selected")).toBeVisible();
    await expect(toolbar.getByRole("button", { name: "Restore" })).toHaveCount(0);
    await toolbar.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByText("Published: 1 product")).toBeVisible();

    await page.goto(`/products/${slug}`);
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    await expect(page.getByText("$38.00").first()).toBeVisible();

    // Editing the price updates the storefront.
    await page.goto(editUrl);
    // Wait for the saved value (the form hydrates its values) before editing.
    await expect(page.getByLabel("Base price")).toHaveValue("38.00");
    await page.getByLabel("Base price").fill("42");
    await save(page, "Save product");
    await page.goto(`/products/${slug}`);
    await expect(page.getByText("$42.00").first()).toBeVisible();

    // Archive removes it from the store; a never-sold product can then be deleted.
    await page.goto(editUrl);
    await page.getByRole("button", { name: `Actions for ${name}` }).click();
    await page.getByRole("menuitem", { name: "Archive" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Archive" }).click();
    await expect(page.locator("[data-sonner-toast]", { hasText: "Archived" })).toBeVisible();
    // Usually immediate; under load a background re-render can briefly serve the old page.
    await expect(async () => {
      await page.goto(`/products/${slug}`);
      await expect(page.getByRole("heading", { name: "Lost in the archive" })).toBeVisible({
        timeout: 2_000,
      });
    }).toPass({ timeout: 15_000 });

    await page.goto(editUrl);
    await page.getByRole("button", { name: `Actions for ${name}` }).click();
    await page.getByRole("menuitem", { name: "Delete permanently" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await expect(page).toHaveURL(/\/admin\/products$/);
  });

  test("validates the editor before saving", async ({ page, isMobile }) => {
    test.skip(isMobile, "Desktop editor flow");
    await signInAsAdmin(page, "/admin/products/new");
    await page.getByRole("button", { name: "Create product" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Fix the highlighted fields." }),
    ).toBeVisible();
    await expect(page.getByLabel("Name", { exact: true })).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByText(/at least one variant/)).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/products\/new$/);
  });
});

test.describe("inventory", () => {
  test("adjust with a reason, see history, export, and import a CSV", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "Desktop table flow");
    test.slow();
    // A throwaway draft with known SKUs, created through the editor.
    const name = unique("E2E Stock");
    await signInAsAdmin(page, "/admin/products/new");
    await page.getByLabel("Name", { exact: true }).fill(name);
    await page.getByLabel("Short description").fill("Stock test product.");
    await page.getByLabel("Description", { exact: true }).fill("Stock test product.");
    await page.getByLabel("Base price").fill("20");
    await page.getByLabel("Category").selectOption({ label: "T-Shirts" });
    const sizes = page.getByRole("group", { name: "Sizes" });
    await page.getByLabel("Colour 1 name").fill("Cream");
    for (const size of ["S", "L", "XL"]) await sizes.getByText(size, { exact: true }).click();
    await page.getByLabel("SKU prefix").fill(`E2E-${Date.now().toString(36).toUpperCase()}`);
    await page.getByRole("button", { name: "Add 1 combination" }).click();
    const sku = await page.getByLabel("SKU, variant 1").inputValue();
    await page.getByRole("button", { name: "Create product" }).click();
    await expect(page).toHaveURL(/\/edit$/);
    const editUrl = page.url();

    await page.goto(`/admin/inventory?q=${encodeURIComponent(sku)}`);
    await page
      .getByRole("button", { name: `Adjust stock for ${sku}` })
      .filter({ visible: true })
      .click();
    const dialog = page.getByRole("dialog", { name: "Adjust stock" });
    // Removing more than is on hand is refused before anything is saved.
    await dialog.getByText("Remove", { exact: true }).click();
    await dialog.getByLabel("Quantity").fill("3");
    await dialog.getByLabel("Reason").selectOption("DAMAGE");
    await dialog.getByLabel(/^Note/).fill("Torn seam");
    await dialog.getByRole("button", { name: "Save adjustment" }).click();
    await expect(dialog.getByText(/below zero|negative/i)).toBeVisible();

    await dialog.getByText("Add", { exact: true }).click();
    await dialog.getByLabel("Quantity").fill("7");
    await dialog.getByLabel("Reason").selectOption("RESTOCK");
    await expect(dialog.getByText("After change").locator("..").getByText("7")).toBeVisible();
    await dialog.getByRole("button", { name: "Save adjustment" }).click();
    await expect(page.getByText(`${sku}: 0 → 7`)).toBeVisible();

    await page
      .getByRole("button", { name: `Stock history for ${sku}` })
      .filter({ visible: true })
      .click();
    const history = page.getByRole("list", { name: "Stock changes" });
    await expect(history.getByText(/Restock/).first()).toBeVisible();
    await expect(history.getByText("+7").first()).toBeVisible();
    await page.keyboard.press("Escape");

    // Export contains the variant with its current stock.
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: "Export CSV" }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^vvrue-inventory-\d{4}-\d{2}-\d{2}\.csv$/);
    const exported = await readFile(await download.path(), "utf8");
    expect(exported).toContain(`${sku},${name},Cream,M,draft,yes,7,0,7,3`);

    // Import: preview flags errors; a clean file applies.
    await page.getByRole("button", { name: "Import CSV" }).click();
    const importer = page.getByRole("dialog", { name: "Import stock from CSV" });
    const file = (body: string) => ({
      name: "stock.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(body),
    });
    await importer
      .getByLabel(/^CSV file/)
      .setInputFiles(file(`sku,stock\n${sku},5\nNO-SUCH-SKU,1\n`));
    await expect(importer.getByRole("status")).toContainText("1 error");
    await expect(importer.getByRole("list", { name: "Errors" })).toContainText("NO-SUCH-SKU");
    await expect(importer.getByRole("button", { name: /^Apply/ })).toBeDisabled();

    await importer
      .getByLabel(/^CSV file/)
      .setInputFiles(file(`sku,stock,low_stock_threshold\n${sku},5,2\n`));
    await expect(importer.getByRole("status")).toContainText("1 change, 0 unchanged, 0 errors");
    await importer.getByLabel("Note (optional)").fill("E2E stocktake");
    await importer.getByRole("button", { name: "Apply 1 change" }).click();
    await expect(page.getByText("Imported: 1 variant updated")).toBeVisible();
    await expect(
      page.getByLabel(`Low-stock threshold for ${sku}`).filter({ visible: true }),
    ).toHaveValue("2");

    await page.goto("/admin/inventory?view=history&reason=CORRECTION");
    await expect(
      page.getByText("CSV import: E2E stocktake").filter({ visible: true }).first(),
    ).toBeVisible();

    // Clean up: never sold, so it can be deleted outright.
    await page.goto(editUrl);
    await page.getByRole("button", { name: `Actions for ${name}` }).click();
    await page.getByRole("menuitem", { name: "Delete permanently" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await expect(page).toHaveURL(/\/admin\/products$/);
  });
});

test.describe("collections", () => {
  test("create, rename, and delete a collection", async ({ page }) => {
    const name = unique("E2E Drop");
    await signInAsAdmin(page, "/admin/collections");
    await page.getByRole("button", { name: "New collection" }).click();
    const dialog = page.getByRole("dialog", { name: "New collection" });
    await dialog.getByLabel("Name").fill(name);
    await expect(dialog.getByLabel("URL slug")).toHaveValue(slugOf(name));
    await dialog.getByLabel("Description", { exact: true }).fill("Made by the end-to-end suite.");
    await dialog.getByRole("button", { name: "Create collection" }).click();
    await expect(page.getByText("Collection created")).toBeVisible();
    const list = page.getByRole("list", { name: "Collections in store order" });
    await expect(list.getByText(name, { exact: true })).toBeVisible();

    // A new collection is routable straight away (a real 200, not the 404 rewrite).
    const response = await page.goto(`/collections/${slugOf(name)}`);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 30_000 });

    await page.goto("/admin/collections");
    const row = list.getByRole("listitem").filter({ hasText: name });
    await row.getByRole("button", { name: "Edit" }).click();
    const edit = page.getByRole("dialog", { name: "Edit collection" });
    await edit.getByLabel("Name").fill(`${name} renamed`);
    await edit.getByRole("button", { name: "Save collection" }).click();
    await expect(page.getByText("Collection saved")).toBeVisible();
    await expect(list.getByText(`${name} renamed`)).toBeVisible();

    await list
      .getByRole("listitem")
      .filter({ hasText: `${name} renamed` })
      .getByRole("button", { name: `Delete ${name} renamed` })
      .click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await expect(page.getByText("Collection deleted")).toBeVisible();
    await expect(list.getByText(`${name} renamed`)).toHaveCount(0);
  });
});
