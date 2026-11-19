import { expect, test, type Page } from "@playwright/test";

async function columnsOf(page: Page) {
  const boxes = await page
    .locator("main article")
    .evaluateAll((cards) =>
      cards.slice(0, 6).map((card) => Math.round(card.getBoundingClientRect().top)),
    );
  const firstRow = boxes.filter((top) => top === boxes[0]);
  return firstRow.length;
}

function cardPrices(page: Page) {
  return page.locator("main article").evaluateAll((cards) =>
    cards.map((card) => {
      const highlighted = card.querySelector("p.font-mono .text-highlight")?.textContent;
      const plain = card.querySelector("p.font-mono span:not(.sr-only)")?.textContent;
      return Number((highlighted ?? plain ?? "").replace(/[^0-9.]/g, ""));
    }),
  );
}

test.describe("catalog layout", () => {
  test.skip(({ isMobile }) => isMobile, "Explicit viewports; runs once");
  // Stagger entrances translate cards briefly; measure the settled layout.
  test.use({ reducedMotion: "reduce" });

  for (const [width, columns] of [
    [390, 2],
    [768, 3],
    [1440, 4],
  ] as const) {
    test(`shows ${columns} columns at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto("/shop");
      await expect(page.locator("main article").first()).toBeVisible();
      expect(await columnsOf(page)).toBe(columns);
    });
  }
});

test.describe("desktop filters", () => {
  test.skip(({ isMobile }) => isMobile, "Sidebar is desktop-only");

  test("sidebar filters update a shareable URL, chips, and results", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/shop");
    const total = Number(
      (
        await page
          .getByText(/^\d+ products?$/)
          .first()
          .textContent()
      )?.match(/\d+/)?.[0],
    );

    const sidebar = page.getByRole("complementary", { name: "Filter" });
    await sidebar.getByRole("button", { name: /^M, \d+ products$/ }).click();
    await expect(page).toHaveURL(/[?&]size=M/);
    await sidebar.getByRole("button", { name: /Washed Black/ }).click();
    await expect(page).toHaveURL(/color=washed-black/);

    const chips = page.getByRole("group", { name: "Active filters" });
    await expect(chips.getByRole("button", { name: "Remove filter: Size M" })).toBeVisible();
    await expect(chips.getByRole("button", { name: "Remove filter: Washed Black" })).toBeVisible();
    const filtered = Number(
      (
        await page
          .getByText(/^\d+ products?$/)
          .first()
          .textContent()
      )?.match(/\d+/)?.[0],
    );
    expect(filtered).toBeLessThan(total);

    // The URL alone reproduces the view.
    const url = page.url();
    await page.goto(url);
    await expect(chips.getByRole("button", { name: "Remove filter: Size M" })).toBeVisible();

    await chips.getByRole("button", { name: "Clear all" }).click();
    await expect(page).toHaveURL(/\/shop$/);
  });

  test("availability and price filters apply on the server", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/shop?max=50&stock=in");
    await expect(page.getByRole("button", { name: /^Remove filter: In stock$/ })).toBeVisible();
    const prices = await cardPrices(page);
    expect(prices.length).toBeGreaterThan(0);
    for (const price of prices) expect(price).toBeLessThanOrEqual(50);
  });

  test("sorting reorders results by effective price", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/shop");
    await page.getByLabel("Sort").selectOption("price-asc");
    await expect(page).toHaveURL(/sort=price-asc/);
    const ascending = await cardPrices(page);
    expect([...ascending].sort((a, b) => a - b)).toEqual(ascending);

    await page.getByLabel("Sort").selectOption("alphabetical");
    await expect(page).toHaveURL(/sort=alphabetical/);
    const names = await page.locator("main article h3").allTextContents();
    expect([...names].sort((a, b) => a.localeCompare(b))).toEqual(names);
  });

  test("filters with no matches show a recoverable empty state", async ({ page }) => {
    await page.goto("/shop?max=1");
    await expect(page.getByRole("heading", { name: "No matches" })).toBeVisible();
    await page.getByRole("link", { name: "Clear filters" }).click();
    await expect(page.locator("main article").first()).toBeVisible();
  });

  test("load more shows a progress summary", async ({ page }) => {
    await page.goto("/shop");
    await expect(page.getByText(/^Showing \d+ of \d+$/)).toBeVisible();
  });
});

test.describe("mobile filter sheet", () => {
  test("drafts filters with a live count, then applies them", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/collections/t-shirts");
    await page.getByRole("button", { name: /^Filter/ }).click();
    const sheet = page.getByRole("dialog", { name: "Filter" });
    await expect(sheet).toBeVisible();
    // Category filter is hidden on a category page.
    await expect(sheet.getByText("Category", { exact: true })).toHaveCount(0);

    await sheet.getByRole("button", { name: /^S, \d+ products$/ }).click();
    const apply = sheet.getByRole("button", { name: /^Show \d+ products?$/ });
    await expect(apply).toBeVisible();
    const label = (await apply.textContent()) ?? "";
    await apply.click();
    await expect(sheet).toBeHidden();
    await expect(page).toHaveURL(/size=S/);
    const count = label.match(/\d+/)?.[0];
    await expect(page.getByText(new RegExp(`^${count} products?$`)).first()).toBeVisible();

    await page.getByRole("button", { name: /^Filter/ }).click();
    await sheet.getByRole("button", { name: "Clear all" }).click();
    await sheet.getByRole("button", { name: /^Show \d+ products?$/ }).click();
    await expect(page).toHaveURL(/\/collections\/t-shirts$/);
  });
});

test.describe("search", () => {
  test("overlay suggests products and supports keyboard selection", async ({ page, isMobile }) => {
    test.skip(isMobile, "Keyboard shortcut is a desktop affordance");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    // The shortcut listener attaches on hydration.
    await page.waitForLoadState("networkidle");
    await page.keyboard.press("/");
    const input = page.getByRole("combobox", { name: "Search products" });
    await expect(input).toBeFocused();
    await input.fill("hood");
    const listbox = page.getByRole("listbox", { name: "Search suggestions" });
    await expect(listbox.getByRole("option", { name: /Hoodie/ }).first()).toBeVisible();

    await input.press("ArrowDown");
    await expect(input).toHaveAttribute("aria-activedescendant", /.+/);

    await input.fill("acid");
    await expect(listbox.getByRole("option", { name: /Acid Wash Zip Hoodie/ })).toBeVisible();
    await listbox.getByRole("option", { name: /Acid Wash Zip Hoodie/ }).click();
    await expect(page).toHaveURL(/\/products\/acid-wash-zip-hoodie$/);
  });

  test("Enter submits to server-rendered results with relevance sorting", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Search" }).first().click();
    const input = page.getByRole("combobox", { name: "Search products" });
    await input.fill("washed");
    await input.press("Enter");
    await expect(page).toHaveURL(/\/search\?q=washed/);
    await expect(page.getByText(/Results for/)).toBeVisible();
    await expect(page.getByLabel("Sort")).toHaveValue("relevance");
    await expect(page.locator("main article").first()).toBeVisible();
  });

  test("shows popular searches without a query and an empty state for no matches", async ({
    page,
  }) => {
    await page.goto("/search");
    await expect(page.getByRole("heading", { name: "Popular searches" })).toBeVisible();
    await page.goto("/search?q=zzzznothing");
    await expect(page.getByRole("heading", { name: "No matches" })).toBeVisible();
  });
});

test.describe("wishlist", () => {
  test("saves products on this device and lists them on /wishlist", async ({ page }) => {
    await page.goto("/shop");
    const first = page.locator("main article").first();
    const name = (await first.locator("h3").textContent())?.trim() ?? "";
    const heart = first.getByRole("button", { name: `Save ${name} to wishlist` });
    await heart.click();
    await expect(
      first.getByRole("button", { name: `Remove ${name} from wishlist` }),
    ).toHaveAttribute("aria-pressed", "true");

    await page.goto("/wishlist");
    await expect(page.getByRole("heading", { level: 3, name })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { level: 3, name })).toBeVisible();

    await page.getByRole("button", { name: "Clear wishlist" }).click();
    await expect(page.getByRole("heading", { name: "Nothing saved yet" })).toBeVisible();
  });
});

test.describe("catalog routes", () => {
  test("category, collection, best-seller, and new-arrival pages render", async ({ page }) => {
    await page.goto("/collections/t-shirts");
    await expect(page.getByRole("heading", { level: 1, name: "T-Shirts" })).toBeVisible();
    await page.goto("/collections/hoodies");
    await expect(page.getByRole("heading", { level: 1, name: "Hoodies" })).toBeVisible();
    await page.goto("/collections/washed-series");
    await expect(page.getByRole("heading", { level: 1, name: "The Washed Series" })).toBeVisible();
    await page.goto("/best-sellers");
    await expect(page.getByLabel("Sort")).toHaveValue("best-selling");
    await page.goto("/new-arrivals");
    await expect(page.getByLabel("Sort")).toHaveValue("newest");
  });

  test("old URLs redirect permanently", async ({ request }) => {
    for (const [from, to] of [
      ["/new", "/new-arrivals"],
      ["/shop/tees", "/collections/t-shirts"],
      ["/shop/hoodies", "/collections/hoodies"],
    ] as const) {
      const response = await request.get(from, { maxRedirects: 0 });
      expect(response.status()).toBe(308);
      expect(response.headers().location).toBe(to);
    }
  });

  test("suggest API validates input", async ({ request }) => {
    const ok = await request.get("/api/search/suggest?q=tee");
    expect(ok.status()).toBe(200);
    const body = (await ok.json()) as { products: unknown[] };
    expect(Array.isArray(body.products)).toBe(true);
    expect((await request.get(`/api/search/suggest?q=${"x".repeat(200)}`)).status()).toBe(400);
  });
});
