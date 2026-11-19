import { z } from "zod";

/**
 * Reusable Zod building blocks shared by forms (client) and Server Actions /
 * Route Handlers (server). Server code must always re-parse input with these
 * schemas; client validation is only for UX.
 */

/** Database identifiers (cuid/cuid2): short, alphanumeric, never user-chosen. */
export const idSchema = z
  .string()
  .trim()
  .min(1, "Invalid identifier")
  .max(64, "Invalid identifier")
  .regex(/^[a-z0-9]+$/i, "Invalid identifier");

export const slugSchema = z
  .string()
  .trim()
  .min(1, "Slug is required")
  .max(120, "Slug is too long")
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers, and hyphens");

// Normalize first, then validate, so pasted addresses with stray spaces/caps pass.
export const emailSchema = z
  .string({ error: "Enter a valid email address" })
  .trim()
  .toLowerCase()
  .max(254, "Email is too long")
  .pipe(z.email({ error: "Enter a valid email address" }));

export const currencyCodeSchema = z
  .string()
  .length(3)
  .regex(/^[A-Z]{3}$/, "Use an ISO 4217 currency code");

/** Integer minor units (cents). Admin input only; storefront prices come from the DB. */
export const moneyAmountSchema = z
  .number({ error: "Enter an amount" })
  .int("Amount must be in whole minor units")
  .nonnegative("Amount cannot be negative")
  .max(100_000_000, "Amount is too large");

/** Money typed into a form ("38" or "38.00"), converted to integer minor units. */
export const moneyInputSchema = z
  .string({ error: "Enter a price" })
  .trim()
  .regex(/^\d{1,6}(\.\d{1,2})?$/, "Enter an amount like 38 or 38.00")
  .transform((value) => Math.round(Number(value) * 100));

/** Optional money input: an empty field becomes null. */
export const optionalMoneyInputSchema = z
  .union([z.literal(""), moneyInputSchema])
  .nullish()
  .transform((value) => (value === "" || value === undefined ? null : value));

/** Minor units → the string a money field shows ("38.00"); null → "". */
export function toMoneyInput(amount: number | null | undefined): string {
  return amount === null || amount === undefined ? "" : (amount / 100).toFixed(2);
}

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(24),
});

export const searchQuerySchema = z
  .string()
  .trim()
  .max(100, "Search is too long")
  .transform((value) => value.replace(/\s+/g, " "));

export type Pagination = z.infer<typeof paginationSchema>;
