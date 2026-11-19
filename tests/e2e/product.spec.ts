import { expect, test, type Page } from "@playwright/test";

/** Waits until the URL-aware product view has hydrated (it replaces the static fallback). */
async function openProduct(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

const sizeRadio = (page: Page, name: string | RegExp) =>
  page.getByRole("group", { name: "Size" }).getByRole("radio", { name });

test.describe("variant selection", () => {
  test("colour + size resolve the SKU and price from the database and sync to the URL", async ({
    page,
  }) => {
    await openProduct(page, "/products/everyday-regular-tee");

    await page.getByRole("radio", { name: "Faded Navy" }).click();
    await expect(page).toHaveURL(/color=faded-navy/);
    await sizeRadio(page, "M").click();
    await expect(page).toHaveURL(/color=faded-navy&size=M/);
    await expect(page.getByTestId("variant-sku")).toHaveText("SKU DEMO-ERT-FN-M");
    await expect(page.locator("#stock-status")).toContainText("In stock.");

    // XXL carries its own price in the database.
    await sizeRadio(page, "XXL").click();
    await expect(page.getByTestId("variant-sku")).toHaveText("SKU DEMO-ERT-FN-XXL");
    await expect(page.getByRole("main").getByText("$42.00").first()).toBeVisible();

    // The URL alone restores the selection.
    await page.reload();
    await expect(sizeRadio(page, "XXL")).toBeChecked();
    await expect(page.getByRole("radio", { name: "Faded Navy" })).toBeChecked();
  });

  test("sold-out combinations are disabled per colour", async ({ page }) => {
    await openProduct(page, "/products/faded-logo-heavyweight-tee?color=ash-grey");
    await expect(sizeRadio(page, "XS, sold out")).toBeDisabled();
    await expect(sizeRadio(page, /^M/)).toBeEnabled();

    await page.getByRole("radio", { name: "Faded Olive" }).click();
    await expect(sizeRadio(page, /^XS/)).toBeEnabled();
    await expect(sizeRadio(page, "XXL, sold out")).toBeDisabled();

    await openProduct(page, "/products/acid-wash-zip-hoodie");
    await expect(sizeRadio(page, "XXL, sold out")).toBeDisabled();
  });

  test("a sold-out size in the URL cannot be added to the bag", async ({ page }) => {
    await openProduct(page, "/products/faded-logo-heavyweight-tee?color=ash-grey&size=XS");
    await expect(page.locator("#stock-status")).toContainText("Sold out in XS.");
    await expect(page.getByRole("button", { name: "Sold out" }).first()).toBeDisabled();
  });

  test("invalid selections are ignored and adding requires a size", async ({ page }) => {
    await openProduct(page, "/products/faded-logo-heavyweight-tee?color=neon-pink&size=ZZZ");
    await expect(page.getByRole("radio", { name: "Faded Olive" })).toBeChecked();
    await expect(
      page.getByRole("group", { name: "Size" }).getByRole("radio", { checked: true }),
    ).toHaveCount(0);

    await page.getByRole("button", { name: "Select a size" }).first().click();
    const error = page.getByRole("alert").filter({ hasText: "Select a size to continue." });
    await expect(error).toBeVisible();
    await expect(page.getByRole("group", { name: "Size" })).toBeFocused();
    await sizeRadio(page, "M").click();
    await expect(error).toHaveCount(0);
  });

  test("low-stock notice and quantity limit follow real inventory", async ({ page }) => {
    await openProduct(page, "/products/acid-wash-zip-hoodie?size=S");
    await expect(page.locator("#stock-status")).toContainText("Only 2 left in S.");
    const quantity = page.getByRole("group", { name: "Quantity" });
    await quantity.getByRole("button", { name: "Increase quantity" }).click();
    await expect(quantity.getByRole("status")).toHaveText("2");
    await expect(quantity.getByRole("button", { name: "Increase quantity" })).toBeDisabled();
  });
});

test.describe("bag", () => {
  test("add to bag opens the drawer; the bag survives a reload and lines can be removed", async ({
    page,
  }) => {
    await openProduct(page, "/products/everyday-regular-tee?color=washed-black&size=L");
    await page
      .getByRole("group", { name: "Quantity" })
      .getByRole("button", { name: "Increase quantity" })
      .click();
    await page.getByRole("button", { name: "Add to bag" }).first().click();

    const drawer = page.getByRole("dialog", { name: /Bag/ });
    await expect(drawer).toBeVisible();
    await expect(
      drawer.getByRole("heading", { name: "Bag (2)" }).or(drawer.getByText("Bag (2)")),
    ).toBeVisible();
    await expect(drawer.getByRole("link", { name: "Everyday Regular Tee" })).toBeVisible();
    await expect(
      drawer.getByText("Washed Black / L").or(drawer.getByText(/Washed Black.*L/)),
    ).toBeVisible();

    await page.reload();
    await page.getByRole("button", { name: "Bag, 2 items" }).first().click();
    await expect(drawer.getByRole("link", { name: "Everyday Regular Tee" })).toBeVisible();

    await drawer.getByRole("button", { name: /^Remove Everyday Regular Tee/ }).click();
    await expect(drawer.getByText("Your bag is empty")).toBeVisible();
  });
});

test.describe("gallery and size guide", () => {
  test("lightbox opens, moves between images, and closes", async ({ page, isMobile }) => {
    await openProduct(page, "/products/archive-box-tee");
    const trigger = page
      .getByRole("button", { name: /image full screen/ })
      .filter({ visible: true })
      .first();
    await trigger.click();
    const viewer = page.getByRole("dialog", { name: /image 1 of/ });
    await expect(viewer).toBeVisible();
    if (isMobile) await viewer.getByRole("button", { name: "Next image" }).click();
    else await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("dialog", { name: /image 2 of/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("size guide switches between cm and inches", async ({ page }) => {
    await openProduct(page, "/products/archive-box-tee");
    await page.getByRole("button", { name: "Size guide" }).click();
    const sheet = page.getByRole("dialog", { name: "Size guide" });
    await expect(sheet).toBeVisible();
    const firstCell = sheet.locator("tbody tr").first().locator("td").first();
    const cm = Number(await firstCell.textContent());
    await sheet.getByRole("button", { name: "in", exact: true }).click();
    await expect(firstCell).not.toHaveText(String(cm));
    const inches = Number(await firstCell.textContent());
    expect(Math.abs(inches * 2.54 - cm)).toBeLessThan(0.2);
  });
});

test.describe("mobile", () => {
  test.skip(({ isMobile }) => !isMobile, "Mobile layout only");

  test("swipe gallery indicators and the sticky add bar", async ({ page }) => {
    await openProduct(page, "/products/washed-heavyweight-hoodie");
    const indicators = page.getByRole("list", { name: "Choose image" }).filter({ visible: true });
    await indicators.getByRole("button").nth(1).click();
    await expect(indicators.getByRole("button").nth(1)).toHaveAttribute("aria-current", "true");

    const bar = page.getByTestId("mobile-add-bar");
    await expect(bar).toHaveAttribute("aria-hidden", "true");
    await page.getByRole("heading", { name: "Reviews" }).scrollIntoViewIfNeeded();
    await expect(bar).toHaveAttribute("aria-hidden", "false");
    await bar.getByRole("button", { name: "Select a size" }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: "Select a size to continue." }),
    ).toBeVisible();
    await expect(page.getByRole("group", { name: "Size" })).toBeInViewport();
  });
});

test("recently viewed lists products from earlier visits", async ({ page }) => {
  // Two full page loads, each waiting for network idle: give it room under load.
  test.slow();
  await openProduct(page, "/products/tour-96-graphic-tee");
  await openProduct(page, "/products/underground-pigment-tee");
  const section = page.getByRole("region", { name: "Recently viewed" });
  await section.scrollIntoViewIfNeeded();
  await expect(section.getByRole("link", { name: /Tour .96 Graphic Tee/ }).first()).toBeVisible();
  await expect(section.getByRole("link", { name: /Underground Pigment/ })).toHaveCount(0);
});

test("archived products return a real 404", async ({ request }) => {
  const response = await request.get("/products/prototype-001-hoodie");
  expect(response.status()).toBe(404);
});
