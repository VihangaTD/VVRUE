import { expect, test, type Page } from "@playwright/test";

const WIDTHS = [320, 375, 390, 430, 768, 1024, 1440] as const;

async function expectNoHorizontalOverflow(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth, "page must not scroll horizontally").toBeLessThanOrEqual(innerWidth);
}

test.describe("responsive layout", () => {
  // Viewport sizes are set explicitly; one browser project is enough.
  test.skip(({ isMobile }) => isMobile, "Runs once on the desktop project");

  for (const width of WIDTHS) {
    test(`no horizontal overflow at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      for (const path of ["/", "/design-system"]) {
        await page.goto(path);
        await expectNoHorizontalOverflow(page);
      }
    });

    test(`header adapts at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");
      const desktop = width >= 1024;
      await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible({
        visible: desktop,
      });
      await expect(page.getByRole("button", { name: "Open menu" })).toBeVisible({
        visible: !desktop,
      });
      await expect(page.getByRole("link", { name: "Wishlist" })).toBeVisible({ visible: desktop });
      await expect(page.getByRole("button", { name: "Bag" })).toBeVisible();

      // Touch targets in the mobile header are at least 44px.
      if (!desktop) {
        const box = await page.getByRole("button", { name: "Open menu" }).boundingBox();
        expect(box?.width).toBeGreaterThanOrEqual(44);
        expect(box?.height).toBeGreaterThanOrEqual(44);
      }
    });
  }
});

test.describe("desktop navigation", () => {
  test.skip(({ isMobile }) => isMobile, "Desktop only");

  test("mega menu opens on hover with links and collection tiles", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Main" });

    // Hover only opens once the nav has hydrated; re-hover until it has.
    await expect(async () => {
      await page.mouse.move(0, 400);
      await nav.getByRole("button", { name: "Shop" }).hover();
      await expect(nav.getByRole("link", { name: "Best sellers" })).toBeVisible({ timeout: 1_000 });
    }).toPass();
    await expect(nav.getByRole("link", { name: /Archive Drop 01/ }).first()).toBeVisible();
  });

  test("mega menu is keyboard accessible and closes on Escape", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Main" });
    const collections = nav.getByRole("button", { name: "Collections" });

    await collections.focus();
    await page.keyboard.press("Enter");
    await expect(collections).toHaveAttribute("aria-expanded", "true");
    await expect(nav.getByRole("link", { name: "All collections", exact: true })).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(collections).toHaveAttribute("aria-expanded", "false");
    await expect(collections).toBeFocused();
  });

  test("header compacts after scrolling and stays sticky", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/design-system");
    const header = page.getByRole("banner");
    await expect(header).not.toHaveAttribute("data-scrolled");
    await page.evaluate(() => window.scrollTo(0, 1200));
    await expect(header).toHaveAttribute("data-scrolled", "true");
    expect((await header.boundingBox())?.y).toBe(0);
  });
});

test.describe("mobile navigation drawer", () => {
  test("drills into nested menus with focus management and Escape handling", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");

    const trigger = page.getByRole("button", { name: "Open menu" });
    await trigger.click();
    const drawer = page.getByRole("dialog", { name: "Menu" });
    await expect(drawer).toBeVisible();

    await drawer.getByRole("button", { name: "Collections" }).click();
    const back = drawer.getByRole("button", { name: "Back" });
    await expect(back).toBeFocused();
    await expect(drawer.getByRole("link", { name: "The Washed Series" })).toBeVisible();

    // Escape steps back a level first, then closes the drawer.
    await page.keyboard.press("Escape");
    await expect(drawer.getByRole("button", { name: "Collections" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(trigger).toBeFocused();
    await expectNoHorizontalOverflow(page);
  });
});

test.describe("cart drawer", () => {
  test("header bag opens an empty bag and closes on Escape", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Bag" }).click();
    const bag = page.getByRole("dialog", { name: /Bag/ });
    await expect(bag).toBeVisible();
    await expect(bag.getByText("Your bag is empty")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(bag).toBeHidden();
  });

  test("showcase bag renders server-priced lines", async ({ page }) => {
    await page.goto("/design-system");
    await page.getByRole("button", { name: "Open sample bag" }).click();
    const bag = page.getByRole("dialog", { name: /Bag \(\d+\)/ });
    await expect(bag).toBeVisible();
    await expect(bag.getByRole("listitem")).toHaveCount(2);
    await expect(bag.getByText(/Subtotal/)).toBeVisible();
    // Checkout ships in a later stage; the button is honestly disabled until then.
    await expect(bag.getByRole("button", { name: "Checkout" })).toBeDisabled();
  });
});

test.describe("design system page", () => {
  test("renders every section with live products and is not indexable", async ({ page }) => {
    await page.goto("/design-system");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    for (const name of [
      "Colour",
      "Type",
      "Buttons",
      "Badges & prices",
      "Forms",
      "Product cards",
      "Motion",
      "Drawers",
      "States",
    ]) {
      await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();
    }
    await expect(page.locator("article").first()).toBeVisible();
    await expect(page.getByRole("link", { name: /Archive Box Tee/ })).toBeVisible();
  });

  test("reduced motion stops announcement rotation and marquees", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.goto("/");
    const message = page.getByRole("region", { name: "Announcements" }).locator("p").first();
    const first = await message.textContent();
    await page.waitForTimeout(6000);
    await expect(message).toHaveText(first ?? "");
    await expect(page.locator(".animate-marquee").first()).toHaveCSS("animation-name", "none");
    await context.close();
  });
});
