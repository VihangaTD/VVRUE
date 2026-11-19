"use server";

import { z } from "zod";

import { getLiveVariant, type LiveVariant } from "@/lib/services/catalog";
import { getSetting } from "@/lib/services/settings";
import { idSchema } from "@/lib/validations/common";

const selectionSchema = z.object({
  productId: idSchema,
  color: z.string().trim().min(1).max(60),
  size: z.string().trim().min(1).max(20),
});

/**
 * Live SKU, price, and stock for a colour + size, read from the database.
 * `available` is capped at the per-line maximum so exact stock levels above
 * what a shopper can buy aren't exposed.
 */
export async function resolveVariantAction(input: unknown): Promise<LiveVariant> {
  const parsed = selectionSchema.safeParse(input);
  if (!parsed.success) return { status: "unavailable" };
  const [live, checkout] = await Promise.all([getLiveVariant(parsed.data), getSetting("checkout")]);
  if (live.status === "unavailable") return live;
  return { ...live, available: Math.min(live.available, checkout.maxQuantityPerLine) };
}
