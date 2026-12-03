import { expect, test } from "@playwright/test";

import { MOCK_RESEND_URL } from "./admin-credentials";

test.describe("homepage", () => {
  test("renders every CMS section in the configured order", async ({ page }) => {
    await page.goto("/");
    const headings = [
      page.getByRole("heading", { level: 1, name: "Worn different." }),
      page.getByRole("region", { name: "VVRUE brand values" }),
      page.getByRole("heading", { level: 2, name: "Latest drop" }),
      page.getByRole("heading", { level: 2, name: "Shop by category" }),
      page.getByRole("heading", { level: 2, name: "Best sellers" }),
      page.getByRole("heading", { level: 2, name: "The Washed Series" }),
      page.getByRole("heading", { level: 2, name: "On sale" }),
      page.getByRole("heading", { level: 2, name: "Made to fade." }),
      page.getByRole("heading", { level: 2, name: "Worn & reviewed" }),
      page.getByRole("heading", { level: 2, name: "Join the underground" }),
      page.getByRole("contentinfo"),
    ];
    let previousY = -1;
    for (const locator of headings) {
      await expect(locator).toBeAttached();
      const y = await locator.evaluate(
        (element) => element.getBoundingClientRect().top + window.scrollY,
      );
      expect(y).toBeGreaterThan(previousY);
      previousY = y;
    }
    await expect(page.getByText("Vintage spirit. Modern uniform.")).toBeVisible();
  });

  test("hero headline words finish their entrance on screen", async ({ page }) => {
    await page.goto("/");
    // The accessible name comes from screen-reader text, so check the visible
    // (animated) words separately: each must come to rest inside its mask.
    const words = page.locator('[data-hero="title"] [data-split]');
    await expect(words.first()).toBeAttached();
    await expect
      .poll(
        () =>
          words.evaluateAll((elements) =>
            elements.every((element) => {
              const matrix = new DOMMatrix(getComputedStyle(element).transform);
              return Math.abs(matrix.m42) < 1;
            }),
          ),
        { timeout: 10_000 },
      )
      .toBe(true);
  });

  test("hero CTAs navigate to the category pages", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "Shop T-Shirts", exact: true }).click();
    await expect(page).toHaveURL(/\/collections\/t-shirts$/);
    await expect(page.getByRole("heading", { level: 1, name: "T-Shirts" })).toBeVisible();

    await page.goto("/");
    await page.getByRole("link", { name: "Shop Hoodies", exact: true }).click();
    await expect(page).toHaveURL(/\/collections\/hoodies$/);
  });

  test("category tiles and product cards lead to real pages", async ({ page }) => {
    await page.goto("/");
    const categories = page.getByRole("region", { name: "Shop by category" });
    await categories.getByRole("link", { name: /Hoodies/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Hoodies" })).toBeVisible();
    await expect(page.locator("article").first()).toBeVisible();

    await page.goto("/");
    const latest = page.getByRole("region", { name: "Latest drop" });
    const firstCard = latest.locator("article").first();
    const name = (await firstCard.getByRole("heading", { level: 3 }).textContent())?.trim() ?? "";
    await firstCard.getByRole("link").click();
    await expect(page).toHaveURL(/\/products\//);
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  });

  test("sale section shows struck-through original prices and discount badges", async ({
    page,
  }) => {
    await page.goto("/");
    const sale = page.getByRole("region", { name: "On sale" });
    const cards = sale.locator("article");
    await expect(cards.first()).toBeVisible();
    const count = await cards.count();
    for (let index = 0; index < count; index += 1) {
      await expect(cards.nth(index).locator("s")).toHaveCount(1);
      await expect(cards.nth(index).getByText(/^−\d+%$/)).toBeVisible();
    }
  });

  test("reviews only show approved content with verified labels and a demo notice", async ({
    page,
  }) => {
    await page.goto("/");
    const reviews = page.getByRole("region", { name: "Worn & reviewed" });
    await expect(reviews.getByText(/approved reviews? · demo content/i)).toBeVisible();
    await expect(reviews.getByText("Verified purchase").first()).toBeVisible();
    await expect(reviews.getByText("Demo review waiting for moderation")).toHaveCount(0);
  });

  test("newsletter validates input and only reports success once the email was sent", async ({
    page,
    request,
  }) => {
    await page.goto("/");
    const newsletter = page.getByRole("region", { name: "Join the underground" });
    const email = newsletter.getByLabel("Email address");

    await email.fill("not-an-email");
    await newsletter.getByRole("button", { name: "Join" }).click();
    await expect(newsletter.getByRole("alert")).toHaveText("Enter a valid email address.");
    await expect(email).toHaveAttribute("aria-invalid", "true");

    // The e2e build sends through the mock Resend API: success means it really went out.
    const address = `e2e-news-${Date.now()}@example.com`;
    await email.fill(address);
    await newsletter.getByRole("checkbox").check();
    await newsletter.getByRole("button", { name: "Join" }).click();
    await expect(newsletter.getByRole("status")).toContainText("check your inbox");
    const sent = await request.get(
      `${MOCK_RESEND_URL}/__test/emails?to=${encodeURIComponent(address)}`,
    );
    const { data } = (await sent.json()) as { data: Array<{ subject: string; html: string }> };
    expect(data).toHaveLength(1);
    expect(data[0]?.subject).toMatch(/^Confirm your .+ subscription$/);
    expect(data[0]?.html).toContain("/newsletter/confirm?token=");
  });

  test("footer links reach content pages and lists payment methods", async ({ page }) => {
    await page.goto("/");
    const footer = page.getByRole("contentinfo");
    for (const label of [
      "Shop all",
      "FAQs",
      "Size guide",
      "Shipping",
      "Returns",
      "Contact",
      "About",
      "Privacy",
      "Terms",
    ]) {
      await expect(footer.getByRole("link", { name: label, exact: true })).toBeVisible();
    }
    await expect(
      footer.getByRole("list", { name: "Accepted payment methods" }).getByRole("listitem"),
    ).toHaveCount(6);
    await footer.getByRole("link", { name: "FAQs", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "FAQs" })).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 2, name: "How do your sizes run?" }),
    ).toBeVisible();
  });

  test("announcements rotate with next/previous and can be paused", async ({ page }) => {
    await page.goto("/");
    const bar = page.getByRole("region", { name: "Announcements" });
    const message = bar.locator("p").first();
    const first = await message.textContent();
    await bar.getByRole("button", { name: "Next announcement" }).click();
    await expect(message).not.toHaveText(first ?? "");
    const pause = bar.getByRole("button", { name: "Pause announcements" });
    await pause.click();
    await expect(bar.getByRole("button", { name: "Resume announcements" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});

test.describe("catalog routes", () => {
  test("sale page lists only reduced products and sorting works", async ({ page }) => {
    await page.goto("/sale?sort=price-asc");
    const cards = page.locator("main article");
    await expect(cards.first()).toBeVisible();
    const prices = await cards.evaluateAll((elements) =>
      elements.map((element) => {
        const text = element.querySelector(".text-highlight")?.textContent ?? "";
        return Number(text.replace(/[^0-9.]/g, ""));
      }),
    );
    expect(prices.length).toBeGreaterThan(0);
    expect([...prices].sort((a, b) => a - b)).toEqual(prices);
    for (let index = 0; index < prices.length; index += 1) {
      await expect(cards.nth(index).locator("s")).toHaveCount(1);
    }
  });

  test("search finds products and shows an empty state for no matches", async ({ page }) => {
    await page.goto("/search?q=hoodie");
    await expect(page.locator("article").first()).toBeVisible();
    await page.goto("/search?q=zzzznotathing");
    await expect(page.getByRole("heading", { name: "No matches" })).toBeVisible();
  });

  test("product page shows live stock, details, and per-variant structured data", async ({
    page,
  }) => {
    await page.goto("/products/acid-wash-zip-hoodie");
    await expect(
      page.getByRole("heading", { level: 1, name: "Acid Wash Zip Hoodie" }),
    ).toBeVisible();
    await expect(
      page.getByRole("group", { name: "Size" }).getByRole("radio", { name: /sold out/ }),
    ).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Select a size" }).first()).toBeEnabled();
    // Product data and breadcrumbs are separate structured-data blocks.
    const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
    const jsonLd = blocks
      .map((text) => JSON.parse(text) as { "@type": string })
      .find((entry) => entry["@type"] === "Product") as unknown as {
      "@type": string;
      offers: Array<{ priceCurrency: string; sku: string; availability: string }>;
    };
    expect(jsonLd["@type"]).toBe("Product");
    expect(jsonLd.offers).toHaveLength(6);
    expect(jsonLd.offers.every((offer) => offer.priceCurrency === "USD")).toBe(true);
    expect(jsonLd.offers.filter((offer) => offer.availability.endsWith("OutOfStock"))).toHaveLength(
      1,
    );
  });

  test("unknown products and pages return 404", async ({ page }) => {
    expect((await page.goto("/products/does-not-exist"))?.status()).toBe(404);
    expect((await page.goto("/pages/does-not-exist"))?.status()).toBe(404);
    expect((await page.goto("/shop/socks"))?.status()).toBe(404); // redirects, then 404s
    expect((await page.goto("/collections/socks"))?.status()).toBe(404);
  });

  test("sitemap lists products, collections, and pages", async ({ request }) => {
    const xml = await (await request.get("/sitemap.xml")).text();
    expect(xml).toContain("/products/archive-box-tee");
    expect(xml).toContain("/collections/washed-series");
    expect(xml).toContain("/pages/faq");
    expect(xml).not.toContain("night-shift-thermal-tee"); // draft
  });
});
