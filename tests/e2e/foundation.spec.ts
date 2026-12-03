import { expect, test } from "@playwright/test";

test.describe("storefront foundation", () => {
  test("home page renders brand shell with SEO metadata", async ({ page }) => {
    await page.goto("/");

    await expect(page).toHaveTitle("VVRUE | Vintage Streetwear");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Worn different.");
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      "content",
      /vintage streetwear/i,
    );
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      "content",
      /\/api\/og|res\.cloudinary\.com/,
    );
    await expect(page.getByRole("banner")).toBeVisible();
    await expect(page.getByRole("contentinfo")).toBeVisible();
  });

  test("skip link moves focus to main content", async ({ page }) => {
    await page.goto("/");
    await page.keyboard.press("Tab");

    const skipLink = page.getByRole("link", { name: "Skip to content" });
    await expect(skipLink).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#main-content$/);
  });

  test("unknown routes show the branded 404 with a 404 status", async ({ page }) => {
    const response = await page.goto("/this-page-does-not-exist");

    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Lost in the archive" })).toBeVisible();
  });

  test("respects reduced motion for the marquee", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.goto("/");

    const track = page.locator(".animate-marquee").first();
    await expect(track).toHaveCSS("animation-name", "none");
    await context.close();
  });
});

test.describe("navigation", () => {
  test("navigating from the bottom of a page opens the next page at the top", async ({ page }) => {
    await page.goto("/");
    const footer = page.getByRole("contentinfo");
    // Jump to the very bottom, as a shopper reaching the footer would
    // ("instant": the page's scroll-smooth would otherwise animate it).
    const toBottom = () =>
      page.evaluate(() =>
        window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }),
      );
    await toBottom();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000);

    // Lands at the top and stays there (nothing restores the old position).
    const expectAtTop = async () => {
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
      await page.waitForTimeout(600);
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
    };

    // A footer link to a short page, then one to a long page.
    await footer.getByRole("link", { name: "About", exact: true }).click();
    await expect(page).toHaveURL(/\/pages\/about$/);
    await expectAtTop();

    // Note the position at the moment of the click: click() may nudge the
    // link into view first, so a reading taken beforehand can be off.
    await toBottom();
    await page.evaluate(() => {
      document.addEventListener(
        "click",
        () => document.documentElement.setAttribute("data-test-left-at", String(window.scrollY)),
        { capture: true, once: true },
      );
    });
    await footer.getByRole("link", { name: "Shop all", exact: true }).click();
    await expect(page).toHaveURL(/\/shop$/);
    await expectAtTop();
    const leftAt = Number(await page.locator("html").getAttribute("data-test-left-at"));
    expect(leftAt).toBeGreaterThan(0);

    // Back returns to where the shopper was, not to the top.
    await page.goBack();
    await expect(page).toHaveURL(/\/pages\/about$/);
    await expect
      .poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - leftAt))
      .toBeLessThanOrEqual(4);
  });

  test("desktop shows the main nav inline", async ({ page, isMobile }) => {
    test.skip(isMobile, "Desktop-only layout");
    await page.goto("/");

    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Open menu" })).toBeHidden();
  });

  test("mobile menu opens, traps focus, and closes with Escape", async ({ page, isMobile }) => {
    test.skip(!isMobile, "Mobile-only layout");
    await page.goto("/");

    await page.getByRole("button", { name: "Open menu" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("navigation", { name: "Mobile" })).toBeVisible();

    // Focus moves into the dialog and stays there while tabbing.
    await expect(dialog.locator(":focus")).toHaveCount(1);
    for (let i = 0; i < 8; i += 1) await page.keyboard.press("Tab");
    await expect(dialog.locator(":focus")).toHaveCount(1);

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });
});

test.describe("platform routes", () => {
  test("health endpoint reports the database as up", async ({ request }) => {
    const response = await request.get("/api/health");
    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toContain("no-store");

    const body = (await response.json()) as { status: string; database: { status: string } };
    expect(body.status).toBe("ok");
    expect(body.database.status).toBe("up");
  });

  test("admin requires signing in", async ({ page }) => {
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/admin\/login$/);
  });

  test("robots.txt blocks private areas and links the sitemap", async ({ request }) => {
    const robots = await (await request.get("/robots.txt")).text();
    expect(robots).toContain("Disallow: /admin");
    expect(robots).toContain("Sitemap:");

    const sitemap = await request.get("/sitemap.xml");
    expect(sitemap.status()).toBe(200);
  });

  test("security headers are set", async ({ request }) => {
    const response = await request.get("/");
    const headers = response.headers();
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["x-powered-by"]).toBeUndefined();
  });
});
