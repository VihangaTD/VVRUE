import { expect, test, type Page } from "@playwright/test";

import { signInAsAdmin } from "./admin-helpers";

/**
 * SEO, security headers, monitoring endpoints, and the analytics screen.
 */

/** Headings must start at one h1 and never skip a level going down. */
async function headingProblems(page: Page) {
  return page.evaluate(() => {
    const headings = Array.from(
      document.querySelectorAll("main h1, main h2, main h3, main h4, main h5, main h6"),
    )
      .filter(
        (element) =>
          (element as HTMLElement).offsetParent !== null || element.closest("[hidden]") === null,
      )
      .map((element) => ({
        level: Number(element.tagName[1]),
        text: element.textContent?.trim() ?? "",
      }));
    const problems: string[] = [];
    const h1s = headings.filter((heading) => heading.level === 1);
    if (h1s.length !== 1) problems.push(`expected one h1, found ${h1s.length}`);
    let previous = 0;
    for (const heading of headings) {
      if (previous && heading.level > previous + 1) {
        problems.push(`h${previous} → h${heading.level} ("${heading.text.slice(0, 40)}")`);
      }
      previous = heading.level;
    }
    return problems;
  });
}

function trackCspViolations(page: Page) {
  const violations: string[] = [];
  page.on("console", (message) => {
    if (/Content Security Policy|Refused to (load|execute|connect|frame)/i.test(message.text())) {
      violations.push(message.text());
    }
  });
  return violations;
}

test.describe("SEO", () => {
  for (const path of [
    "/",
    "/shop",
    "/collections/t-shirts",
    "/products/everyday-regular-tee",
    "/pages/contact",
    "/cart",
    "/wishlist",
    "/search?q=tee",
  ]) {
    test(`${path} has one h1 and an unbroken heading outline`, async ({ page }) => {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      expect(await headingProblems(page)).toEqual([]);
    });
  }

  test("product pages carry canonical, Open Graph, availability, and structured data", async ({
    page,
  }) => {
    await page.goto("/products/everyday-regular-tee");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      /\/products\/everyday-regular-tee$/,
    );
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", /Everyday/);
    await expect(page.locator('meta[name="product:availability"]')).toHaveAttribute(
      "content",
      /in stock|out of stock/,
    );
    await expect(page.locator('meta[name="product:price:currency"]')).toHaveAttribute(
      "content",
      "USD",
    );
    const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
    const data = blocks.map((text) => JSON.parse(text) as Record<string, unknown>);
    const product = data.find((entry) => entry["@type"] === "Product") as {
      offers: Array<{ availability: string; price: string; priceCurrency: string }>;
      url: string;
    };
    expect(product.url).toMatch(/\/products\/everyday-regular-tee$/);
    expect(product.offers.length).toBeGreaterThan(0);
    expect(product.offers[0]!.availability).toMatch(
      /^https:\/\/schema\.org\/(InStock|OutOfStock)$/,
    );
    const breadcrumb = data.find((entry) => entry["@type"] === "BreadcrumbList") as {
      itemListElement: Array<{ name: string; position: number }>;
    };
    expect(breadcrumb.itemListElement.map((item) => item.position)).toEqual([1, 2, 3]);
    // Every product image has alt text.
    const missingAlt = await page.locator("main img:not([alt])").count();
    expect(missingAlt).toBe(0);
  });

  test("collections have breadcrumbs; robots and sitemap are served", async ({ page, request }) => {
    await page.goto("/collections/t-shirts");
    const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
    expect(blocks.some((text) => text.includes('"BreadcrumbList"'))).toBe(true);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      /\/collections\/t-shirts$/,
    );

    const robots = await (await request.get("/robots.txt")).text();
    expect(robots).toContain("Disallow: /admin");
    expect(robots).toContain("Disallow: /orders/");
    expect(robots).toContain("Disallow: /reviews/");
    expect(robots).toMatch(/Sitemap: .*\/sitemap\.xml/);
    const sitemap = await (await request.get("/sitemap.xml")).text();
    expect(sitemap).toContain("/products/everyday-regular-tee");
    expect(sitemap).toContain("/collections/t-shirts");
    expect(sitemap).not.toContain("/admin");
  });
});

test.describe("security and monitoring", () => {
  test("sends security headers and loads key pages without CSP violations", async ({ page }) => {
    const violations = trackCspViolations(page);
    const response = await page.goto("/");
    const headers = response!.headers();
    expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(headers["content-security-policy"]).toContain("object-src 'none'");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["strict-transport-security"]).toContain("max-age=");
    expect(headers["x-powered-by"]).toBeUndefined();
    for (const path of ["/products/everyday-regular-tee", "/shop", "/pages/contact"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
    }
    expect(violations).toEqual([]);
  });

  test("accepts CSP reports and same-origin client error reports only", async ({
    page,
    request,
  }) => {
    const report = await request.post("/api/csp-report", {
      data: {
        "csp-report": {
          "violated-directive": "img-src",
          "blocked-uri": "https://evil.test/x.png?t=1",
        },
      },
      headers: { "content-type": "application/csp-report" },
    });
    expect(report.status()).toBe(204);

    await page.goto("/");
    const origin = new URL(page.url()).origin;
    const crossSite = await request.post("/api/monitoring/client-error", {
      data: { message: "x", path: "/", boundary: "store" },
      headers: { origin: "https://evil.test" },
    });
    expect(crossSite.status()).toBe(403);
    const sameSite = await page.request.post("/api/monitoring/client-error", {
      data: { message: "Test error from e2e", path: "/shop?token=secret", boundary: "store" },
      headers: { origin },
    });
    expect(sameSite.status()).toBe(204);
  });

  test("admin exports require a session", async ({ request }) => {
    expect((await request.get("/api/admin/analytics/export?report=summary")).status()).toBe(401);
    expect((await request.get("/api/admin/subscribers/export")).status()).toBe(401);
  });
});

test.describe("analytics", () => {
  test("shows verified sales figures with date filters and CSV export", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "Admin screen runs on desktop");
    await signInAsAdmin(page, "/admin/analytics");
    const figures = page
      .getByRole("region", { name: "Key figures" })
      .or(page.getByLabel("Key figures"));
    for (const label of [
      "Net revenue",
      "Paid orders",
      "Average order value",
      "Units sold",
      "Refunds issued",
      "Returning customers",
    ]) {
      await expect(figures.getByText(label, { exact: true })).toBeVisible();
    }
    for (const title of [
      "Revenue over time",
      "Best-selling t-shirts",
      "Best-selling hoodies",
      "Sales by collection",
      "Discount codes",
      "Payment methods",
      "Refunds",
      "Low-stock items",
    ]) {
      await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
    }

    await page.getByRole("link", { name: "Last 12 months" }).click();
    await expect(page).toHaveURL(/preset=12m/);
    await expect(page.getByRole("link", { name: "Last 12 months" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    const csv = await page.request.get("/api/admin/analytics/export?report=summary&preset=12m");
    expect(csv.headers()["content-type"]).toMatch(/text\/csv/);
    const text = await csv.text();
    expect(text).toContain("metric,value");
    expect(text).toContain("paid_orders,");
    expect(text).not.toMatch(/@/);
    const products = await (
      await page.request.get("/api/admin/analytics/export?report=products&preset=12m")
    ).text();
    expect(products).toContain("category,product,slug,units,sales_before_refunds");
  });
});
