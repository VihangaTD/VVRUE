import { describe, expect, it } from "vitest";

import { countCatalogResultsAction, getWishlistProductsAction } from "@/lib/actions/catalog";
import { runCatalogQuery } from "@/lib/catalog/engine";
import { EMPTY_FILTERS } from "@/lib/catalog/query";
import { prisma } from "@/lib/db/prisma";
import { cancelOrder, markOrderPaid, recordPaymentAttempt } from "@/lib/services/orders";
import {
  fetchCatalogRows,
  fetchSearchSuggestions,
  toPrefixTsQuery,
} from "@/lib/storefront/catalog-search";

import { createCategory, createProduct, placeOrder } from "./factories";

async function namedProduct(
  name: string,
  data: {
    tags?: string[];
    shortDescription?: string;
    color?: string;
    categoryId?: string;
    isFeatured?: boolean;
  } = {},
) {
  const product = await createProduct({ variants: [{ color: data.color ?? "Black", stock: 5 }] });
  return prisma.product.update({
    where: { id: product.id },
    data: {
      name,
      tags: data.tags ?? [],
      shortDescription: data.shortDescription ?? "Plain description",
      ...(data.categoryId ? { categoryId: data.categoryId } : {}),
      ...(data.isFeatured ? { isFeatured: true } : {}),
    },
  });
}

describe("full-text search", () => {
  it("builds safe prefix queries", () => {
    expect(toPrefixTsQuery("Washed  hood!")).toBe("washed:* & hood:*");
    expect(toPrefixTsQuery("'); DROP TABLE x; --")).toBe("drop:* & table:* & x:*");
    expect(toPrefixTsQuery("   ")).toBeNull();
  });

  it("matches word prefixes and stems, ranking name matches above description matches", async () => {
    const nameHit = await namedProduct("Washed Hoodie");
    const descHit = await namedProduct("Plain Crew", {
      shortDescription: "A tee for people who love hoodies",
    });
    await namedProduct("Boxy Tee");

    const { rows } = await fetchCatalogRows({ kind: "search", q: "hood" });
    const ranked = runCatalogQuery(rows, { filters: EMPTY_FILTERS, sort: "relevance" }).ids;
    expect(ranked).toEqual([nameHit.id, descHit.id]);
  });

  it("matches tags, colours, and category names that aren't in the product text", async () => {
    const tagged = await namedProduct("Night Tee", { tags: ["thermal"] });
    const rust = await namedProduct("Day Tee", { color: "Burnt Rust" });
    const category = await prisma.productCategory.create({
      data: { name: "Outerwear", slug: "outerwear" },
    });
    const jacket = await namedProduct("Coach", { categoryId: category.id });

    expect((await fetchCatalogRows({ kind: "search", q: "therm" })).rows.map((r) => r.id)).toEqual([
      tagged.id,
    ]);
    expect((await fetchCatalogRows({ kind: "search", q: "rust" })).rows.map((r) => r.id)).toEqual([
      rust.id,
    ]);
    expect(
      (await fetchCatalogRows({ kind: "search", q: "outerwear" })).rows.map((r) => r.id),
    ).toEqual([jacket.id]);
  });

  it("never returns unpublished products", async () => {
    const draft = await namedProduct("Secret Hoodie");
    await prisma.product.update({ where: { id: draft.id }, data: { status: "DRAFT" } });
    expect((await fetchCatalogRows({ kind: "search", q: "secret" })).rows).toHaveLength(0);
  });
});

describe("catalog scopes", () => {
  it("scopes by category, collection, new arrivals, sale, and best sellers", async () => {
    const hoodies = await createCategory();
    const inCategory = await namedProduct("Cat Hoodie", { categoryId: hoodies.id });
    const old = await namedProduct("Old Tee");
    await prisma.product.update({
      where: { id: old.id },
      data: { publishedAt: new Date(Date.now() - 200 * 86_400_000) },
    });
    const flaggedNew = await namedProduct("Flagged Tee");
    await prisma.product.update({
      where: { id: flaggedNew.id },
      data: { publishedAt: new Date(Date.now() - 200 * 86_400_000), isNewArrival: true },
    });
    const sale = await createProduct({ basePrice: 4000, compareAtPrice: 6000 });
    await prisma.collection.create({
      data: { name: "Drop", slug: "drop", products: { create: { productId: sale.id } } },
    });

    const ids = async (scope: Parameters<typeof fetchCatalogRows>[0]) =>
      (await fetchCatalogRows(scope)).rows.map((r) => r.id).sort();

    expect(await ids({ kind: "category", slug: hoodies.slug })).toEqual([inCategory.id]);
    expect(await ids({ kind: "collection", slug: "drop" })).toEqual([sale.id]);
    expect(await ids({ kind: "sale" })).toEqual([sale.id]);
    const newIds = await ids({ kind: "new" });
    expect(newIds).toContain(flaggedNew.id);
    expect(newIds).not.toContain(old.id);
  });

  it("prices rows with active campaigns and computes availability", async () => {
    const product = await createProduct({
      basePrice: 5000,
      variants: [
        { size: "S", stock: 0 },
        { size: "M", stock: 2 },
      ],
    });
    await prisma.promotionCampaign.create({
      data: {
        name: "Flash",
        slug: "flash",
        type: "PERCENTAGE",
        value: 10,
        startsAt: new Date(Date.now() - 60_000),
        products: { create: { productId: product.id } },
      },
    });
    const [row] = (await fetchCatalogRows({ kind: "all" })).rows;
    expect(row?.isOnSale).toBe(true);
    expect(
      row?.variants.map((variant) => [variant.size, variant.price, variant.available]),
    ).toEqual([
      ["S", 4500, 0],
      ["M", 4500, 2],
    ]);
  });
});

describe("best selling", () => {
  it("tracks units sold on payment and reverses them on cancellation", async () => {
    const product = await createProduct({ variants: [{ stock: 10 }] });
    const order = await placeOrder([{ variantId: product.variants[0]?.id ?? "", quantity: 3 }]);
    await recordPaymentAttempt({
      orderId: order.id,
      provider: "STRIPE",
      providerReference: "cs_units",
    });
    await markOrderPaid({
      provider: "STRIPE",
      providerReference: "cs_units",
      amount: order.total,
      currency: "USD",
    });
    // Idempotent: a webhook retry doesn't double count.
    await markOrderPaid({
      provider: "STRIPE",
      providerReference: "cs_units",
      amount: order.total,
      currency: "USD",
    });
    expect((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).unitsSold).toBe(
      3,
    );

    const { rows } = await fetchCatalogRows({ kind: "best" });
    expect(rows.map((r) => r.id)).toContain(product.id);

    await cancelOrder({ orderId: order.id, reason: "test", actor: { actorType: "SYSTEM" } });
    expect((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).unitsSold).toBe(
      0,
    );
  });
});

describe("search suggestions", () => {
  it("suggests tag terms, products, and category links for a prefix", async () => {
    await namedProduct("Acid Wash Hoodie", { tags: ["acid-wash", "hoodie"] });
    const category = await prisma.productCategory.create({
      data: { name: "Hoodies", slug: "hoodies" },
    });
    await namedProduct("Pullover", { categoryId: category.id, tags: ["hoodie"] });

    const suggestions = await fetchSearchSuggestions("hood");
    expect(suggestions.terms).toContain("hoodie");
    expect(suggestions.products.map((product) => product.name)).toContain("Acid Wash Hoodie");
    expect(suggestions.links).toContainEqual({
      label: "Hoodies",
      href: "/collections/hoodies",
      kind: "category",
    });
  });

  it("returns popular terms and best sellers for an empty query, never the demo tag", async () => {
    await namedProduct("A", { tags: ["demo", "heavyweight"] });
    await namedProduct("B", { tags: ["demo", "heavyweight", "boxy"] });
    const suggestions = await fetchSearchSuggestions("");
    expect(suggestions.terms[0]).toBe("heavyweight");
    expect(suggestions.terms).not.toContain("demo");
    expect(suggestions.products.length).toBeGreaterThan(0);
  });
});

describe("catalog server actions", () => {
  it("rejects malformed input instead of querying", async () => {
    expect(
      await countCatalogResultsAction({
        scope: { kind: "everything" },
        search: "",
        defaultSort: "featured",
      }),
    ).toBeNull();
    expect(
      await countCatalogResultsAction({
        scope: { kind: "category", slug: "../etc" },
        search: "",
        defaultSort: "featured",
      }),
    ).toBeNull();
    expect(
      await countCatalogResultsAction({
        scope: { kind: "all" },
        search: "",
        defaultSort: "random",
      }),
    ).toBeNull();
  });

  it("returns wishlist products for valid ids only", async () => {
    const product = await createProduct();
    const draft = await createProduct({ status: "DRAFT" });
    expect(
      (await getWishlistProductsAction([product.id, draft.id, "missing"])).map((card) => card.id),
    ).toEqual([product.id]);
    expect(await getWishlistProductsAction("not-an-array")).toEqual([]);
    expect(await getWishlistProductsAction(["$bad id"])).toEqual([]);
  });
});
