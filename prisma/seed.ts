/**
 * Seeds the database with DEMONSTRATION CONTENT for local development.
 *
 *   pnpm db:seed    (runs `prisma db seed`)
 *   pnpm db:reset   (drops, re-migrates, and re-seeds)
 *
 * Refuses to run against a database that already has products, and refuses
 * to run in production unless ALLOW_DEMO_SEED=1 is set explicitly.
 * Demo orders are created through the real checkout/payment services so the
 * seed doubles as an end-to-end exercise of the order pipeline.
 */
import "dotenv/config";

import { prisma } from "../lib/db/prisma";
import type { FulfillmentStatus, PaymentProvider } from "../lib/generated/prisma/enums";
import { addToCart, applyCartDiscount, createCart } from "../lib/services/cart";
import { createOrderFromCart } from "../lib/services/checkout";
import {
  cancelOrder,
  markOrderPaid,
  recordPaymentAttempt,
  recordRefund,
} from "../lib/services/orders";
import {
  createShipment,
  markDelivered,
  markPacked,
  markProcessing,
  markShipped,
} from "../lib/services/fulfillment";
import { setSetting } from "../lib/services/settings";
import { syncDemoStorefront } from "./seed/storefront";
import type { AddressInput } from "../lib/validations/checkout";
import { sizeGuideMeasurementsSchema } from "../lib/validations/content";
import type { SettingKey } from "../lib/validations/settings";
import { DEMO_REVIEWS, DEMO_SETTINGS, DEMO_SIZE_GUIDES } from "./seed/content";
import {
  DEMO_COLLECTIONS,
  DEMO_PRODUCTS,
  SIZES,
  demoCollectionImageKey,
  demoImageKey,
  type DemoColor,
} from "./seed/data";
import { BRAND } from "../lib/brand";

const DAY = 86_400_000;
const now = new Date();
const daysAgo = (days: number) => new Date(now.getTime() - days * DAY);

function code(slug: string) {
  const words = slug.split("-");
  return (
    words.length > 1 ? words.map((word) => word[0]).join("") : slug.slice(0, 3)
  ).toUpperCase();
}

async function guard() {
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_DEMO_SEED !== "1") {
    throw new Error("Refusing to seed demo data in production. Set ALLOW_DEMO_SEED=1 to override.");
  }
  const existing = await prisma.product.count();
  if (existing > 0) {
    throw new Error(
      `Database already contains ${existing} products. Run \`pnpm db:reset\` to wipe and re-seed.`,
    );
  }
}

async function seedSettings() {
  for (const key of Object.keys(DEMO_SETTINGS) as SettingKey[]) {
    await setSetting(key, DEMO_SETTINGS[key], { description: `Demo ${key} settings` });
  }
}

async function seedSizeGuides() {
  const ids = new Map<string, string>();
  for (const guide of DEMO_SIZE_GUIDES) {
    const measurements = sizeGuideMeasurementsSchema.parse(guide.measurements);
    const row = await prisma.sizeGuide.create({
      data: { ...guide, measurements, unit: "CM" },
    });
    ids.set(guide.slug, row.id);
  }
  return ids;
}

async function seedCategories() {
  const tees = await prisma.productCategory.create({
    data: {
      name: "T-Shirts",
      slug: "t-shirts",
      description: "Heavyweight oversized and regular tees.",
      position: 0,
      seoTitle: "Oversized vintage T-shirts",
      seoDescription: `Heavyweight, garment-washed oversized tees from ${BRAND.name}.`,
    },
  });
  const hoodies = await prisma.productCategory.create({
    data: {
      name: "Hoodies",
      slug: "hoodies",
      description: "Brushed fleece hoodies and zips with vintage washes.",
      position: 1,
      seoTitle: "Heavyweight vintage hoodies",
      seoDescription: `Washed, heavyweight hoodies and zip-ups from ${BRAND.name}.`,
    },
  });
  return new Map([
    ["t-shirts", tees.id],
    ["hoodies", hoodies.id],
  ]);
}

async function mediaAsset(storageKey: string, alt: string, width = 800, height = 1000) {
  return prisma.mediaAsset.create({
    data: {
      provider: "LOCAL",
      storageKey,
      url: `/${storageKey}`,
      format: "svg",
      width,
      height,
      alt,
      folder: "demo",
    },
  });
}

async function seedCollections() {
  const ids = new Map<string, string>();
  for (const collection of DEMO_COLLECTIONS) {
    const hero = await mediaAsset(
      demoCollectionImageKey(collection.slug),
      `${collection.name} collection (demo illustration)`,
      1600,
      900,
    );
    const row = await prisma.collection.create({
      data: { ...collection, heroImageId: hero.id, seoTitle: collection.name },
    });
    ids.set(collection.slug, row.id);
  }
  return ids;
}

async function seedProducts(refs: {
  categories: Map<string, string>;
  sizeGuides: Map<string, string>;
  collections: Map<string, string>;
}) {
  const productIds = new Map<string, string>();

  for (const [productIndex, demo] of DEMO_PRODUCTS.entries()) {
    const variants = demo.colors.flatMap((color, colorIndex) =>
      SIZES.map((size, sizeIndex) => ({
        sku: `DEMO-${code(demo.slug)}-${code(color.slug)}-${size}`,
        size,
        color: color.name,
        colorHex: color.hex,
        price: demo.sizePrices?.[size] ?? null,
        stock: demo.stockOverrides?.[`${color.slug}:${size}`] ?? demo.stock[size],
        lowStockThreshold: 3,
        weightGrams: demo.garment === "tee" ? 280 : 720,
        position: colorIndex * 10 + sizeIndex,
      })),
    );

    const publishedAt = demo.status === "DRAFT" ? null : daysAgo(60 - productIndex * 5);
    const product = await prisma.product.create({
      data: {
        name: demo.name,
        slug: demo.slug,
        shortDescription: demo.shortDescription,
        description: demo.description,
        status: demo.status,
        categoryId: refs.categories.get(demo.category) ?? "",
        sizeGuideId: refs.sizeGuides.get(demo.sizeGuide),
        basePrice: demo.basePrice,
        compareAtPrice: demo.compareAtPrice ?? null,
        currency: "USD",
        fit: demo.fit,
        material: demo.material,
        fabricWeightGsm: demo.fabricWeightGsm,
        careInstructions: demo.careInstructions,
        washFinish: demo.washFinish,
        tags: demo.tags,
        seoTitle: demo.name,
        seoDescription: demo.shortDescription,
        isFeatured: demo.flags?.featured ?? false,
        isNewArrival: demo.flags?.newArrival ?? false,
        isBestSeller: demo.flags?.bestSeller ?? false,
        publishedAt,
        archivedAt: demo.status === "ARCHIVED" ? daysAgo(10) : null,
        variants: { create: variants },
        collections: {
          create: demo.collections.map((slug, position) => ({
            collectionId: refs.collections.get(slug) ?? "",
            position: productIndex * 10 + position,
          })),
        },
      },
      include: { variants: true },
    });
    productIds.set(demo.slug, product.id);

    // Opening stock goes through the ledger like every other stock change.
    await prisma.inventoryAdjustment.createMany({
      data: product.variants
        .filter((variant) => variant.stock > 0)
        .map((variant) => ({
          variantId: variant.id,
          delta: variant.stock,
          stockAfter: variant.stock,
          reason: "INITIAL_STOCK" as const,
          note: "Demo seed opening stock",
        })),
    });

    // Images: per-colour front/back, plus one detail and one lifestyle shot.
    const images: Array<{
      key: string;
      type: "FRONT" | "BACK" | "DETAIL" | "LIFESTYLE";
      color: DemoColor | null;
      alt: string;
    }> = [];
    for (const color of demo.colors) {
      images.push(
        {
          key: demoImageKey(demo.slug, "front", color),
          type: "FRONT",
          color,
          alt: `${demo.name} in ${color.name}, front view (demo illustration)`,
        },
        {
          key: demoImageKey(demo.slug, "back", color),
          type: "BACK",
          color,
          alt: `${demo.name} in ${color.name}, back view (demo illustration)`,
        },
      );
    }
    const primary = demo.colors[0];
    images.splice(
      2,
      0,
      {
        key: demoImageKey(demo.slug, "detail"),
        type: "DETAIL",
        color: null,
        alt: `${demo.name} fabric and label detail (demo illustration)`,
      },
      {
        key: demoImageKey(demo.slug, "lifestyle"),
        type: "LIFESTYLE",
        color: primary ?? null,
        alt: `${demo.name} lookbook shot (demo illustration)`,
      },
    );
    for (const [position, image] of images.entries()) {
      const asset = await mediaAsset(image.key, image.alt);
      await prisma.productImage.create({
        data: {
          productId: product.id,
          mediaAssetId: asset.id,
          type: image.type,
          color: image.type === "DETAIL" ? null : (image.color?.name ?? null),
          alt: image.alt,
          position,
        },
      });
    }
  }
  return productIds;
}

async function seedPromotions(productIds: Map<string, string>) {
  const campaign = await prisma.promotionCampaign.create({
    data: {
      name: "Autumn Archive Sale (demo)",
      slug: "autumn-archive-sale",
      description: "Demo campaign: 20% off selected washed pieces.",
      type: "PERCENTAGE",
      value: 20,
      priority: 10,
      startsAt: daysAgo(1),
      endsAt: new Date(now.getTime() + 45 * DAY),
      products: { create: [{ productId: productIds.get("underground-pigment-tee") ?? "" }] },
    },
  });

  await prisma.discount.createMany({
    data: [
      {
        code: "WELCOME10",
        description: "Demo: 10% off first order over $50",
        type: "PERCENTAGE",
        value: 10,
        minimumSubtotal: 5000,
        perCustomerLimit: 1,
      },
      {
        code: "FREESHIP",
        description: "Demo: free standard shipping over $75",
        type: "FREE_SHIPPING",
        value: 0,
        minimumSubtotal: 7500,
      },
      {
        code: "VVDEMO15",
        description: "Demo: $15 off orders over $100",
        type: "FIXED_AMOUNT",
        value: 1500,
        currency: "USD",
        minimumSubtotal: 10_000,
        usageLimit: 100,
        campaignId: campaign.id,
      },
      {
        code: "SUMMER96",
        description: "Demo: expired summer code",
        type: "PERCENTAGE",
        value: 20,
        startsAt: daysAgo(120),
        endsAt: daysAgo(30),
      },
    ],
  });
  return campaign;
}

async function seedContent() {
  await syncDemoStorefront(prisma);

  await prisma.newsletterSubscriber.createMany({
    data: [
      {
        email: "jordan.demo@example.com",
        status: "SUBSCRIBED",
        source: "checkout",
        unsubscribeToken: "demo-unsubscribe-token-jordan-0001",
        confirmedAt: daysAgo(20),
      },
      {
        email: "priya.demo@example.com",
        status: "SUBSCRIBED",
        source: "homepage",
        unsubscribeToken: "demo-unsubscribe-token-priya-00001",
        confirmedAt: daysAgo(12),
      },
    ],
  });
}

// -----------------------------------------------------------------------------
// Demo orders — created through the real services
// -----------------------------------------------------------------------------

type DemoOrderSpec = {
  key: string;
  email: string;
  name: [string, string];
  lines: Array<{ slug: string; color: string; size: string; quantity: number }>;
  discountCode?: string;
  shippingMethodCode?: "standard" | "express";
  placedDaysAgo: number;
  pay?: PaymentProvider;
  fulfillment?: FulfillmentStatus[];
  refund?: number;
  cancel?: string;
};

const DEMO_ADDRESS = (first: string, last: string, index: number): AddressInput => ({
  firstName: first,
  lastName: last,
  line1: `${100 + index} Demo Street`,
  city: "Brooklyn",
  region: "NY",
  postalCode: "11201",
  country: "US",
});

const DEMO_ORDERS: DemoOrderSpec[] = [
  {
    key: "jordan-1",
    email: "jordan.demo@example.com",
    name: ["Jordan", "Demo"],
    lines: [
      { slug: "archive-box-tee", color: "Washed Black", size: "L", quantity: 2 },
      { slug: "washed-heavyweight-hoodie", color: "Washed Black", size: "L", quantity: 1 },
    ],
    placedDaysAgo: 24,
    pay: "STRIPE",
    fulfillment: ["PROCESSING", "SHIPPED", "DELIVERED"],
  },
  {
    key: "alex-1",
    email: "alex.demo@example.com",
    name: ["Alex", "Demo"],
    lines: [{ slug: "washed-heavyweight-hoodie", color: "Faded Olive", size: "M", quantity: 1 }],
    shippingMethodCode: "express",
    placedDaysAgo: 9,
    pay: "PAYPAL",
    fulfillment: ["PROCESSING", "SHIPPED"],
  },
  {
    key: "sam-1",
    email: "sam.demo@example.com",
    name: ["Sam", "Demo"],
    lines: [
      { slug: "tour-96-graphic-tee", color: "Bone", size: "M", quantity: 1 },
      { slug: "everyday-regular-tee", color: "Ash Grey", size: "XXL", quantity: 1 },
    ],
    discountCode: "WELCOME10",
    placedDaysAgo: 3,
    pay: "STRIPE",
    fulfillment: ["PROCESSING"],
  },
  {
    key: "riley-1",
    email: "riley.demo@example.com",
    name: ["Riley", "Demo"],
    lines: [
      { slug: "faded-logo-heavyweight-tee", color: "Faded Olive", size: "S", quantity: 1 },
      { slug: "acid-wash-zip-hoodie", color: "Ash Grey", size: "M", quantity: 1 },
    ],
    placedDaysAgo: 15,
    pay: "STRIPE",
    fulfillment: ["PROCESSING", "SHIPPED", "DELIVERED"],
    refund: 2000,
  },
  {
    key: "casey-1",
    email: "casey.demo@example.com",
    name: ["Casey", "Demo"],
    lines: [{ slug: "archive-pullover-hoodie", color: "Dune Sand", size: "L", quantity: 1 }],
    placedDaysAgo: 1,
    pay: "PAYPAL",
  },
  {
    key: "morgan-1",
    email: "morgan.demo@example.com",
    name: ["Morgan", "Demo"],
    lines: [{ slug: "underground-pigment-tee", color: "Burnt Rust", size: "M", quantity: 2 }],
    placedDaysAgo: 0,
  },
  {
    key: "taylor-1",
    email: "taylor.demo@example.com",
    name: ["Taylor", "Demo"],
    lines: [{ slug: "everyday-regular-tee", color: "Faded Navy", size: "S", quantity: 1 }],
    placedDaysAgo: 6,
    cancel: "Customer changed their mind (demo)",
  },
];

async function seedOrders() {
  const created: string[] = [];
  for (const [index, spec] of DEMO_ORDERS.entries()) {
    const placedAt = daysAgo(spec.placedDaysAgo);
    const cart = await createCart();
    for (const line of spec.lines) {
      const variant = await prisma.productVariant.findFirstOrThrow({
        where: { product: { slug: line.slug }, color: line.color, size: line.size },
        select: { id: true },
      });
      await addToCart(cart.token, { variantId: variant.id, quantity: line.quantity });
    }
    if (spec.discountCode) await applyCartDiscount(cart.token, spec.discountCode);

    const order = await createOrderFromCart(
      {
        cartToken: cart.token,
        idempotencyKey: `demo-seed-order-${spec.key}`,
        email: spec.email,
        shippingAddress: DEMO_ADDRESS(spec.name[0], spec.name[1], index),
        shippingMethodCode: spec.shippingMethodCode ?? "standard",
        acceptsMarketing: index % 2 === 0,
      },
      { now: placedAt },
    );

    if (spec.pay) {
      const providerReference = `demo_${spec.pay.toLowerCase()}_${spec.key}`;
      await recordPaymentAttempt({ orderId: order.id, provider: spec.pay, providerReference });
      await markOrderPaid({
        provider: spec.pay,
        providerReference,
        providerPaymentId: `${providerReference}_capture`,
        amount: order.total,
        currency: order.currency,
        methodType: spec.pay === "PAYPAL" ? "paypal" : "card",
        actor: { actorType: "SYSTEM" },
      });
      await prisma.order.update({
        where: { id: order.id },
        data: { paidAt: new Date(placedAt.getTime() + 4 * 60_000) },
      });
    }
    // Walk the real fulfillment workflow (processing → packed → shipment → shipped → delivered).
    const actor = { actorType: "SYSTEM" as const };
    for (const step of spec.fulfillment ?? []) {
      if (step === "PROCESSING") await markProcessing({ orderId: order.id, actor });
      if (step === "SHIPPED") {
        await markPacked({ orderId: order.id, actor });
        await createShipment({
          orderId: order.id,
          actor,
          carrierCode: "ups",
          trackingNumber: `1ZDEMO${order.orderNumber}`,
        });
        await markShipped({ orderId: order.id, actor });
      }
      if (step === "DELIVERED") await markDelivered({ orderId: order.id, actor });
    }
    if (spec.refund) {
      await recordRefund({
        orderId: order.id,
        amount: spec.refund,
        reason: "Demo: goodwill partial refund for delayed delivery",
        providerRefundId: `demo_refund_${spec.key}`,
        actor: { actorType: "SYSTEM" },
      });
    }
    if (spec.cancel) {
      await cancelOrder({
        orderId: order.id,
        reason: spec.cancel,
        actor: { actorType: "CUSTOMER" },
      });
    }
    await prisma.order.update({ where: { id: order.id }, data: { createdAt: placedAt } });
    created.push(`#${order.orderNumber} ${spec.email}`);
  }
  return created;
}

async function seedReviews(productIds: Map<string, string>) {
  for (const [index, review] of DEMO_REVIEWS.entries()) {
    const productId = productIds.get(review.product) ?? "";
    const purchase = await prisma.order.findFirst({
      where: {
        email: review.email,
        paymentStatus: { in: ["PAID", "PARTIALLY_REFUNDED"] },
        items: { some: { productId } },
      },
      select: { id: true, customerId: true },
    });
    await prisma.customerReview.create({
      data: {
        productId,
        authorName: review.authorName,
        email: review.email,
        rating: review.rating,
        title: review.title,
        body: review.body,
        fitFeedback: review.fitFeedback,
        status: "APPROVED",
        isVerifiedPurchase: Boolean(purchase),
        orderId: purchase?.id,
        customerId: purchase?.customerId,
        moderatedAt: daysAgo(index + 1),
        createdAt: daysAgo(index + 2),
      },
    });
  }
  await prisma.customerReview.create({
    data: {
      productId: productIds.get("archive-pullover-hoodie") ?? "",
      authorName: "Pending P.",
      email: "pending.demo@example.com",
      rating: 4,
      body: "Demo review waiting for moderation in the admin dashboard.",
      status: "PENDING",
    },
  });
}

async function main() {
  await guard();
  console.warn(`Seeding ${BRAND.name} DEMO data…`);
  await seedSettings();
  const sizeGuides = await seedSizeGuides();
  const categories = await seedCategories();
  const collections = await seedCollections();
  const productIds = await seedProducts({ categories, sizeGuides, collections });
  await seedPromotions(productIds);
  await seedContent();
  const orders = await seedOrders();
  await seedReviews(productIds);

  const counts = {
    products: await prisma.product.count(),
    variants: await prisma.productVariant.count(),
    images: await prisma.productImage.count(),
    orders: orders.length,
    reviews: await prisma.customerReview.count(),
  };
  console.warn("Demo seed complete:", counts);
  console.warn("Demo orders:", orders.join(", "));
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
