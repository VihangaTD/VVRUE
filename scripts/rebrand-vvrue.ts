/**
 * Data migration for the vv → VVRUE rebrand. Updates brand-facing content
 * already stored in the database; code defaults are handled in lib/brand.ts.
 *
 *   pnpm brand:migrate            # dry run: lists every change, writes nothing
 *   pnpm brand:migrate --apply    # applies them in one transaction
 *
 * Idempotent: a second run finds nothing to change. Only the standalone brand
 * word is replaced, never inside email addresses, URLs, slugs, or codes.
 *
 * Touched: store/SEO settings, homepage sections, content pages and documents,
 * banners, navigation labels, product/collection/category/size-guide copy,
 * campaign names, and image alt text.
 * Never touched: orders and their snapshots, payments, refunds, shipments,
 * customers, reviews, discounts and codes, SKUs, slugs, emails sent, webhook
 * events, audit logs, and content revision history.
 *
 * Storefront pages are cached: restart the server (or redeploy, or save any
 * setting in the admin) after applying so the new copy shows everywhere.
 */
import "dotenv/config";

import { BRAND } from "../lib/brand";
import { prisma } from "../lib/db/client";
import type { Prisma } from "../lib/generated/prisma/client";

const apply = process.argv.includes("--apply");

/** The brand word on its own: not part of an email, domain, path, or identifier. */
const OLD_BRAND = /(?<![\w@./-])vv(?![\w@/-]|\.\w)/gi;
/** Demo placeholder contact address from the original seed. */
const DEMO_SUPPORT_EMAIL = "support@vv.example";

/**
 * Stored SEO titles that end in the brand ("Shipping — vv"). The page title
 * template appends the brand already, so the suffix is dropped instead of
 * renamed; this also fixes titles that showed the brand twice.
 */
const BRAND_SUFFIX = /\s*[—|·:-]\s*vv\s*$/i;

function swapText(value: string): string {
  return value.replaceAll(DEMO_SUPPORT_EMAIL, "support@example.com").replace(OLD_BRAND, BRAND.name);
}

function swapSeoTitle(value: string): string {
  return swapText(value.replace(BRAND_SUFFIX, ""));
}

function swapJson(value: unknown): unknown {
  if (typeof value === "string") return swapText(value);
  if (Array.isArray(value)) return value.map(swapJson);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, inner]) => [
        key,
        swapJson(inner),
      ]),
    );
  }
  return value;
}

type Change = { table: string; id: string; field: string; before: string; after: string };
const changes: Change[] = [];
const updates: Array<() => Prisma.PrismaPromise<unknown>> = [];

const show = (value: unknown) => {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > 140 ? `${text.slice(0, 140)}…` : text;
};

/** Plans an update for the given text and JSON fields of one row. */
function plan<T extends Record<string, unknown>>(
  table: string,
  row: T & { id: string },
  textFields: Array<keyof T & string>,
  jsonFields: Array<keyof T & string>,
  run: (data: Record<string, unknown>) => Prisma.PrismaPromise<unknown>,
) {
  const data: Record<string, unknown> = {};
  for (const field of textFields) {
    const before = row[field];
    if (typeof before !== "string") continue;
    const after = field === "seoTitle" ? swapSeoTitle(before) : swapText(before);
    if (after !== before) {
      data[field] = after;
      changes.push({ table, id: row.id, field, before: show(before), after: show(after) });
    }
  }
  for (const field of jsonFields) {
    const before = row[field];
    if (before === null || before === undefined) continue;
    const after = swapJson(before);
    if (JSON.stringify(after) !== JSON.stringify(before)) {
      data[field] = after;
      changes.push({ table, id: row.id, field, before: show(before), after: show(after) });
    }
  }
  if (Object.keys(data).length > 0) updates.push(() => run(data));
}

async function main() {
  for (const row of await prisma.siteSetting.findMany()) {
    let value = swapJson(row.value) as Record<string, unknown>;
    if (row.key === "store" && value.supportEmail === DEMO_SUPPORT_EMAIL) {
      value = { ...value, supportEmail: "support@example.com" };
    }
    if (JSON.stringify(value) !== JSON.stringify(row.value)) {
      changes.push({
        table: "SiteSetting",
        id: row.key,
        field: "value",
        before: show(row.value),
        after: show(value),
      });
      updates.push(() =>
        prisma.siteSetting.update({
          where: { key: row.key },
          data: { value: value as Prisma.InputJsonValue },
        }),
      );
    }
  }

  for (const row of await prisma.homepageSection.findMany()) {
    plan(
      "HomepageSection",
      row,
      ["label", "heading", "subheading", "body", "ctaLabel"],
      ["settings"],
      (data) => prisma.homepageSection.update({ where: { id: row.id }, data }),
    );
  }
  for (const row of await prisma.contentPage.findMany()) {
    plan(
      "ContentPage",
      row,
      ["title", "excerpt", "seoTitle", "seoDescription"],
      ["blocks", "draft"],
      (data) => prisma.contentPage.update({ where: { id: row.id }, data }),
    );
  }
  for (const row of await prisma.contentDocument.findMany()) {
    // Documents are keyed by name ("homepage", "navigation", …), not an id.
    plan("ContentDocument", { ...row, id: row.key }, [], ["draft", "published"], (data) =>
      prisma.contentDocument.update({ where: { key: row.key }, data }),
    );
  }
  for (const row of await prisma.banner.findMany()) {
    plan("Banner", row, ["message", "linkLabel"], [], (data) =>
      prisma.banner.update({ where: { id: row.id }, data }),
    );
  }
  for (const row of await prisma.navigationItem.findMany()) {
    plan("NavigationItem", row, ["label"], [], (data) =>
      prisma.navigationItem.update({ where: { id: row.id }, data }),
    );
  }
  for (const row of await prisma.product.findMany()) {
    plan(
      "Product",
      row,
      [
        "name",
        "shortDescription",
        "description",
        "material",
        "careInstructions",
        "seoTitle",
        "seoDescription",
      ],
      [],
      (data) => prisma.product.update({ where: { id: row.id }, data }),
    );
  }
  for (const row of await prisma.collection.findMany()) {
    plan("Collection", row, ["name", "description", "seoTitle", "seoDescription"], [], (data) =>
      prisma.collection.update({ where: { id: row.id }, data }),
    );
  }
  for (const row of await prisma.productCategory.findMany()) {
    plan(
      "ProductCategory",
      row,
      ["name", "description", "seoTitle", "seoDescription"],
      [],
      (data) => prisma.productCategory.update({ where: { id: row.id }, data }),
    );
  }
  for (const row of await prisma.sizeGuide.findMany()) {
    plan("SizeGuide", row, ["name", "description", "fitNotes"], [], (data) =>
      prisma.sizeGuide.update({ where: { id: row.id }, data }),
    );
  }
  for (const row of await prisma.promotionCampaign.findMany()) {
    plan("PromotionCampaign", row, ["name", "description"], [], (data) =>
      prisma.promotionCampaign.update({ where: { id: row.id }, data }),
    );
  }
  for (const row of await prisma.productImage.findMany()) {
    plan("ProductImage", row, ["alt"], [], (data) =>
      prisma.productImage.update({ where: { id: row.id }, data }),
    );
  }
  for (const row of await prisma.mediaAsset.findMany()) {
    plan("MediaAsset", row, ["alt"], [], (data) =>
      prisma.mediaAsset.update({ where: { id: row.id }, data }),
    );
  }

  const print = (line: string) => process.stdout.write(`${line}\n`);
  for (const change of changes) {
    print(`${change.table} ${change.id} · ${change.field}`);
    print(`  - ${change.before}`);
    print(`  + ${change.after}`);
  }
  print(`\n${changes.length} field change(s) in ${updates.length} row(s).`);

  if (!apply) {
    print("Dry run: nothing written. Re-run with --apply to save these changes.");
    return;
  }
  if (updates.length > 0) {
    await prisma.$transaction(updates.map((update) => update()));
  }
  print("Applied. Restart or redeploy so cached pages pick up the new copy.");
}

main()
  .catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
