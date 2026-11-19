import { expect, test, type Page } from "@playwright/test";

/**
 * The shopping journey at every supported width: navigation, search
 * overlay, filters, product options, size guide, cart drawer, checkout up to
 * payment, and forms. At each step the page must not scroll sideways, and
 * overlays must open, trap the page, and close with Escape.
 */

const WIDTHS = [320, 375, 390, 430, 768, 1024, 1440] as const;

async function expectNoSidewaysScroll(page: Page, where: string) {
  const overflow = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    // Name the culprits: elements past the edge that no scroll or clip container contains.
    const contained = (element: Element) => {
      for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        if (getComputedStyle(parent).overflowX !== "visible") return true;
      }
      return false;
    };
    const offenders = Array.from(document.querySelectorAll("body *"))
      .filter((element) => element.getBoundingClientRect().right > width + 1 && !contained(element))
      .slice(0, 3)
      .map(
        (element) => `${element.tagName.toLowerCase()}.${String(element.className).slice(0, 60)}`,
      );
    return { scroll: document.documentElement.scrollWidth - width, offenders };
  });
  expect(
    overflow.scroll,
    `${where}: page scrolls sideways (${overflow.offenders.join(", ")})`,
  ).toBeLessThanOrEqual(1);
}

for (const width of WIDTHS) {
  test.describe(`${width}px`, () => {
    test.skip(({ isMobile }) => isMobile, "Widths are set explicitly in the desktop project");
    test.use({ viewport: { width, height: width < 768 ? 800 : 900 }, hasTouch: width < 1024 });

    test("navigation, search, filters, and product options", async ({ page }) => {
      test.slow();
      await page.goto("/");
      await expectNoSidewaysScroll(page, "home");

      // Navigation: the mobile menu below the desktop breakpoint, the main nav above it.
      const menuButton = page.getByRole("button", { name: "Open menu" });
      if (await menuButton.isVisible()) {
        await expect(async () => {
          await menuButton.click();
          await expect(page.getByRole("dialog")).toBeVisible({ timeout: 1500 });
        }).toPass({ timeout: 15_000 });
        const menu = page.getByRole("dialog");
        await expect(menu.getByRole("navigation", { name: "Mobile" })).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(menu).toBeHidden();
      } else {
        await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
      }

      // Search overlay.
      await page.getByRole("button", { name: "Search" }).first().click();
      const search = page.getByRole("combobox", { name: "Search products" });
      await expect(search).toBeVisible();
      await search.fill("tee");
      await expect(page.getByRole("listbox", { name: "Search suggestions" })).toBeVisible();
      await expectNoSidewaysScroll(page, "search overlay");
      await page.keyboard.press("Escape");
      await expect(search).toBeHidden();

      // Filters: the sidebar on wide screens, the sheet otherwise.
      await page.goto("/shop");
      await expectNoSidewaysScroll(page, "shop");
      const sidebar = page.getByRole("complementary", { name: "Filter" });
      if (width >= 1280) {
        await sidebar.getByRole("button", { name: /^M, \d+ products$/ }).click();
        await expect(page).toHaveURL(/[?&]size=M/);
      } else {
        await page.getByRole("button", { name: /^Filter/ }).click();
        const sheet = page.getByRole("dialog", { name: "Filter" });
        await expect(sheet).toBeVisible();
        await expectNoSidewaysScroll(page, "filter sheet");
        await sheet.getByRole("button", { name: /^M, \d+ products$/ }).click();
        await sheet.getByRole("button", { name: /^Show \d+ products?$/ }).click();
        await expect(sheet).toBeHidden();
        await expect(page).toHaveURL(/[?&]size=M/);
      }
      await expectNoSidewaysScroll(page, "filtered shop");

      // Product options and the size guide.
      await page.goto("/products/everyday-regular-tee");
      await page.waitForLoadState("networkidle");
      await expectNoSidewaysScroll(page, "product");
      await page.getByRole("radio", { name: "Faded Navy" }).click();
      await expect(page).toHaveURL(/color=faded-navy/);
      const size = page.getByRole("group", { name: "Size" }).getByRole("radio", { name: "M" });
      await size.click();
      await expect(page).toHaveURL(/color=faded-navy&size=M/);
      await expect(size).toBeChecked();
      await expect(page.getByTestId("variant-sku")).toHaveText("SKU DEMO-ERT-FN-M");
      await page.getByRole("button", { name: "Size guide" }).first().click();
      const guide = page.getByRole("dialog", { name: "Size guide" });
      await expect(guide).toBeVisible();
      await expectNoSidewaysScroll(page, "size guide");
      await page.keyboard.press("Escape");
      await expect(guide).toBeHidden();
    });

    test("cart drawer, checkout, and forms", async ({ page }) => {
      test.slow();
      await page.route("https://js.stripe.com/**", (route) => route.abort());
      await page.route(/^https:\/\/[^/]*paypal\.com\//, (route) => route.abort());
      await page.goto("/products/everyday-regular-tee?color=faded-navy&size=M");
      await page.waitForLoadState("networkidle");
      await page.getByRole("button", { name: "Add to bag" }).first().click();
      const drawer = page.getByRole("dialog", { name: /Bag/ });
      await expect(drawer).toBeVisible();
      await expectNoSidewaysScroll(page, "cart drawer");
      await expect(drawer.getByText("Everyday Regular Tee").first()).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(drawer).toBeHidden();

      await page.goto("/checkout");
      await expectNoSidewaysScroll(page, "checkout");
      await page.getByRole("button", { name: /Continue to payment/ }).click();
      await expect(page.getByText(/Enter (a valid email|your email)/i).first()).toBeVisible();
      await page
        .getByLabel("Email", { exact: true })
        .fill(`e2e-width-${width}-${Date.now()}@example.com`);
      await page.getByLabel("Phone", { exact: true }).fill("+1 212 555 0100");
      await page.getByLabel("Country", { exact: true }).selectOption("US");
      await page.getByLabel("First name", { exact: true }).fill("Width");
      await page.getByLabel("Last name", { exact: true }).fill("Tester");
      await page.getByLabel("Address", { exact: true }).fill("1 Test Street");
      await page.getByLabel("City", { exact: true }).fill("New York");
      await page.getByLabel("State", { exact: true }).selectOption("NY");
      await page.getByLabel("ZIP code", { exact: true }).fill("10001");
      await page.getByRole("button", { name: /Continue to payment/ }).click();
      await expect(page.getByRole("heading", { name: "Payment" })).toBeVisible();
      await expect(page.getByRole("group", { name: "Payment method" })).toBeVisible();
      await expectNoSidewaysScroll(page, "payment step");

      await page.goto("/pages/contact");
      const form = page.getByRole("form", { name: "Send us a message" });
      await form.getByRole("button", { name: "Send message" }).click();
      await expect(form.getByText("Enter your name")).toBeVisible();
      await expectNoSidewaysScroll(page, "contact form errors");

      await page.goto("/");
      const newsletter = page.getByRole("region", { name: "Join the underground" });
      await newsletter.scrollIntoViewIfNeeded();
      await newsletter.getByRole("button", { name: "Join" }).click();
      await expect(newsletter.getByRole("alert")).toBeVisible();
      await expectNoSidewaysScroll(page, "newsletter errors");
    });
  });
}
