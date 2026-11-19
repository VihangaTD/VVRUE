import "server-only";

import { prisma } from "@/lib/db/prisma";
import type { DbClient } from "@/lib/db/types";
import { generateToken } from "@/lib/security/tokens";
import { buildQuote, type Quote, type QuoteInput } from "@/lib/services/checkout";
import { DISCOUNT_REJECTION_MESSAGES, normalizeDiscountCode } from "@/lib/services/discounts";
import { DomainError } from "@/lib/services/errors";
import { getAvailability } from "@/lib/services/inventory";
import { getSetting } from "@/lib/services/settings";
import { cartLineInputSchema } from "@/lib/validations/checkout";
import { idSchema } from "@/lib/validations/common";

/**
 * Server-side cart. The browser only holds an opaque token (httpOnly cookie);
 * lines store variant + quantity, and every price is recomputed on read.
 */

export async function getActiveCart(token: string | null | undefined, db: DbClient = prisma) {
  if (!token) return null;
  const cart = await db.cart.findUnique({
    where: { token },
    include: { items: { orderBy: { createdAt: "asc" } } },
  });
  if (!cart || cart.status !== "ACTIVE" || cart.expiresAt <= new Date()) return null;
  return cart;
}

export async function createCart(db: DbClient = prisma) {
  const [{ currency }, { cartTtlDays }] = await Promise.all([
    getSetting("shipping", db),
    getSetting("checkout", db),
  ]);
  return db.cart.create({
    data: {
      token: generateToken(),
      currency,
      expiresAt: new Date(Date.now() + cartTtlDays * 86_400_000),
    },
    include: { items: true },
  });
}

/** Returns the active cart for the token, or a fresh one (caller sets the cookie). */
export async function getOrCreateCart(token: string | null | undefined, db: DbClient = prisma) {
  return (await getActiveCart(token, db)) ?? createCart(db);
}

async function assertSellableVariant(variantId: string, db: DbClient) {
  const variant = await db.productVariant.findUnique({
    where: { id: variantId },
    select: { isActive: true, product: { select: { status: true, isActive: true } } },
  });
  if (
    !variant ||
    !variant.isActive ||
    !variant.product.isActive ||
    variant.product.status !== "PUBLISHED"
  ) {
    throw new DomainError("UNAVAILABLE", "This item is no longer available");
  }
}

/**
 * Sets a line to an exact quantity (0 removes it), capped by available stock
 * and the per-line maximum. Returns the quantity actually saved.
 */
export async function setCartItemQuantity(
  token: string,
  rawInput: { variantId: string; quantity: number },
  db: DbClient = prisma,
): Promise<{ cartId: string; quantity: number; capped: boolean }> {
  const { variantId, quantity } = cartLineInputSchema.parse(rawInput);
  const cart = await getActiveCart(token, db);
  if (!cart) throw new DomainError("NOT_FOUND", "Cart not found");

  if (quantity === 0) {
    await db.cartItem.deleteMany({ where: { cartId: cart.id, variantId } });
    return { cartId: cart.id, quantity: 0, capped: false };
  }

  await assertSellableVariant(variantId, db);
  const [{ maxQuantityPerLine }, availability, holds] = await Promise.all([
    getSetting("checkout", db),
    getAvailability([variantId], db),
    getCartHolds(cart.id, db),
  ]);
  const available = (availability.get(variantId) ?? 0) + (holds.get(variantId) ?? 0);
  if (available === 0) throw new DomainError("OUT_OF_STOCK", "This size is sold out");

  const finalQuantity = Math.min(quantity, available, maxQuantityPerLine);
  await db.cartItem.upsert({
    where: { cartId_variantId: { cartId: cart.id, variantId } },
    create: { cartId: cart.id, variantId, quantity: finalQuantity },
    update: { quantity: finalQuantity },
  });
  return { cartId: cart.id, quantity: finalQuantity, capped: finalQuantity < quantity };
}

/** Adds units to a line (creating it if needed). */
export async function addToCart(
  token: string,
  rawInput: { variantId: string; quantity: number },
  db: DbClient = prisma,
) {
  const variantId = idSchema.parse(rawInput.variantId);
  if (!Number.isSafeInteger(rawInput.quantity) || rawInput.quantity < 1) {
    throw new DomainError("VALIDATION", "Quantity must be at least 1");
  }
  const cart = await getActiveCart(token, db);
  if (!cart) throw new DomainError("NOT_FOUND", "Cart not found");
  const current = cart.items.find((item) => item.variantId === variantId)?.quantity ?? 0;
  return setCartItemQuantity(token, { variantId, quantity: current + rawInput.quantity }, db);
}

/**
 * Validates and stores a discount code on the cart. Rejected codes are not
 * saved; the reason is returned for display.
 */
export async function applyCartDiscount(token: string, code: string, db: DbClient = prisma) {
  const cart = await getActiveCart(token, db);
  if (!cart) throw new DomainError("NOT_FOUND", "Cart not found");
  const normalized = normalizeDiscountCode(code);
  if (!normalized) throw new DomainError("VALIDATION", "Enter a discount code");

  // Price the bag with the code so product/collection targeting is checked too.
  const quote = await priceCart({ ...cart, discountCode: normalized }, db);
  if (quote.discount?.status !== "applied") {
    const reason = quote.discount?.reason ?? "NOT_FOUND";
    throw new DomainError("INVALID_DISCOUNT", DISCOUNT_REJECTION_MESSAGES[reason], { reason });
  }
  await db.cart.update({ where: { id: cart.id }, data: { discountCode: quote.discount.code } });
  return quote.discount.code;
}

export async function removeCartDiscount(token: string, db: DbClient = prisma) {
  const cart = await getActiveCart(token, db);
  if (!cart) throw new DomainError("NOT_FOUND", "Cart not found");
  await db.cart.update({ where: { id: cart.id }, data: { discountCode: null } });
}

type CartWithItems = NonNullable<Awaited<ReturnType<typeof getActiveCart>>>;

/**
 * Units held for this cart's own unpaid checkout. While a checkout is open
 * those units are reserved, but they are the shopper's, so pricing counts
 * them as available instead of flagging the bag as short on stock.
 */
export async function getCartHolds(cartId: string, db: DbClient = prisma) {
  const holds = await db.inventoryReservation.findMany({
    where: { status: "ACTIVE", order: { cartId, status: "PENDING" } },
    select: { variantId: true, quantity: true },
  });
  const byVariant = new Map<string, number>();
  for (const hold of holds) {
    byVariant.set(hold.variantId, (byVariant.get(hold.variantId) ?? 0) + hold.quantity);
  }
  return byVariant;
}

/** Full server-side pricing of the cart. */
export async function priceCart(
  cart: CartWithItems,
  db: DbClient = prisma,
  options: Pick<QuoteInput, "shippingMethodCode" | "destination" | "email"> = {},
): Promise<Quote> {
  return buildQuote(
    {
      lines: cart.items.map((item) => ({ variantId: item.variantId, quantity: item.quantity })),
      currency: cart.currency,
      discountCode: cart.discountCode,
      email: options.email || cart.email,
      shippingMethodCode: options.shippingMethodCode,
      destination: options.destination,
      heldQuantities: await getCartHolds(cart.id, db),
    },
    { db },
  );
}

export async function getCartSummary(token: string | null | undefined, db: DbClient = prisma) {
  const cart = await getActiveCart(token, db);
  if (!cart) return null;
  const quote = await priceCart(cart, db);
  return {
    token: cart.token,
    itemCount: cart.items.reduce((sum, item) => sum + item.quantity, 0),
    quote,
  };
}

/** Marks long-idle carts abandoned (housekeeping job). */
export async function abandonExpiredCarts(now = new Date(), db: DbClient = prisma) {
  const { count } = await db.cart.updateMany({
    where: { status: "ACTIVE", expiresAt: { lte: now } },
    data: { status: "ABANDONED" },
  });
  return count;
}
