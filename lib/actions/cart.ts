"use server";

import { z } from "zod";

import { logger } from "@/lib/observability/logger";
import { readCartToken, writeCartToken } from "@/lib/cart/cookie";
import { getCartSnapshot, type CartSnapshot } from "@/lib/cart/snapshot";
import {
  addToCart,
  applyCartDiscount,
  getOrCreateCart,
  removeCartDiscount,
  setCartItemQuantity,
} from "@/lib/services/cart";
import { isDomainError } from "@/lib/services/errors";
import { sweepExpiredCheckouts } from "@/lib/services/maintenance";
import { discountCodeSchema } from "@/lib/validations/checkout";
import { idSchema } from "@/lib/validations/common";

export type CartActionResult =
  | { ok: true; snapshot: CartSnapshot; notice?: string }
  | { ok: false; error: string; snapshot?: CartSnapshot };

const lineSchema = z.object({
  variantId: idSchema,
  quantity: z.number().int().min(1).max(100),
});

const ERROR_MESSAGES: Record<string, string> = {
  OUT_OF_STOCK: "That size just sold out.",
  UNAVAILABLE: "This item is no longer available.",
  NOT_FOUND: "Your bag has expired. Please try again.",
  VALIDATION: "Please choose a valid size and quantity.",
};

async function failure(error: unknown): Promise<CartActionResult> {
  if (isDomainError(error)) {
    return {
      ok: false,
      error: ERROR_MESSAGES[error.code] ?? error.message,
      snapshot: await getCartSnapshot(await readCartToken()),
    };
  }
  logger.error("[cart]", error);
  return { ok: false, error: "Something went wrong. Please try again." };
}

/** Current cart for the bag drawer and header count. */
export async function getCartAction(): Promise<CartSnapshot> {
  return getCartSnapshot(await readCartToken());
}

/**
 * Adds units of a variant. Price and availability are resolved on the
 * server; quantities are capped by live stock and the per-line maximum.
 */
export async function addToCartAction(input: unknown): Promise<CartActionResult> {
  const parsed = lineSchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: ERROR_MESSAGES.VALIDATION ?? "Invalid selection." };

  try {
    // Abandoned checkouts may be holding the stock this shopper wants.
    await sweepExpiredCheckouts();
    const cart = await getOrCreateCart(await readCartToken());
    await writeCartToken(cart.token, cart.expiresAt);
    const result = await addToCart(cart.token, parsed.data);
    const snapshot = await getCartSnapshot(cart.token);
    return {
      ok: true,
      snapshot,
      notice: result.capped
        ? `Only ${result.quantity} available, so that's how many are in your bag.`
        : undefined,
    };
  } catch (error) {
    return failure(error);
  }
}

/** Sets a line to an exact quantity (0 removes it). */
export async function updateCartLineAction(input: unknown): Promise<CartActionResult> {
  const parsed = z
    .object({ variantId: idSchema, quantity: z.number().int().min(0).max(100) })
    .safeParse(input);
  if (!parsed.success)
    return { ok: false, error: ERROR_MESSAGES.VALIDATION ?? "Invalid quantity." };

  const token = await readCartToken();
  if (!token) return { ok: false, error: ERROR_MESSAGES.NOT_FOUND ?? "Cart not found." };
  try {
    if (parsed.data.quantity > 0) await sweepExpiredCheckouts();
    const result = await setCartItemQuantity(token, parsed.data);
    return {
      ok: true,
      snapshot: await getCartSnapshot(token),
      notice: result.capped ? `Only ${result.quantity} available.` : undefined,
    };
  } catch (error) {
    return failure(error);
  }
}

export async function removeCartLineAction(variantId: unknown): Promise<CartActionResult> {
  return updateCartLineAction({ variantId, quantity: 0 });
}

/**
 * Saves a discount code on the cart after validating it against the current
 * subtotal. The code is re-validated on every later price calculation, so a
 * code that stops qualifying (e.g. the bag drops below its minimum) is
 * reported rather than applied.
 */
export async function applyDiscountAction(code: unknown): Promise<CartActionResult> {
  const parsed = discountCodeSchema.safeParse(code);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Enter a discount code" };
  }
  const token = await readCartToken();
  if (!token) return { ok: false, error: ERROR_MESSAGES.NOT_FOUND ?? "Cart not found." };
  try {
    const applied = await applyCartDiscount(token, parsed.data);
    return { ok: true, snapshot: await getCartSnapshot(token), notice: `${applied} applied` };
  } catch (error) {
    return failure(error);
  }
}

export async function removeDiscountAction(): Promise<CartActionResult> {
  const token = await readCartToken();
  if (!token) return { ok: false, error: ERROR_MESSAGES.NOT_FOUND ?? "Cart not found." };
  try {
    await removeCartDiscount(token);
    return { ok: true, snapshot: await getCartSnapshot(token) };
  } catch (error) {
    return failure(error);
  }
}
