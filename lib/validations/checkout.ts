import { z } from "zod";

import { emailSchema, idSchema } from "@/lib/validations/common";
import { CHECKOUT_PAYMENT_PROVIDERS } from "@/lib/validations/settings";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === "" ? undefined : value))
    .optional();

/** Countries whose addresses need a state/province/territory. */
const REGION_REQUIRED = new Set(["US", "CA", "AU"]);

const POSTAL_PATTERNS: Record<string, { pattern: RegExp; example: string }> = {
  US: { pattern: /^\d{5}(-\d{4})?$/, example: "10001" },
  CA: { pattern: /^[A-Z]\d[A-Z] ?\d[A-Z]\d$/i, example: "M5V 2T6" },
  GB: { pattern: /^[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}$/i, example: "SW1A 1AA" },
  AU: { pattern: /^\d{4}$/, example: "2000" },
};

export const phoneSchema = z
  .string({ error: "Enter a phone number" })
  .trim()
  .min(1, "Enter a phone number")
  .max(40, "Phone number is too long")
  .refine((value) => /^\+?[\d\s().-]+$/.test(value), "Use digits, spaces, and + ( ) - only")
  .refine((value) => {
    const digits = value.replace(/\D/g, "").length;
    return digits >= 7 && digits <= 15;
  }, "Enter a valid phone number");

export const addressSchema = z
  .object({
    firstName: z.string().trim().min(1, "First name is required").max(80),
    lastName: z.string().trim().min(1, "Last name is required").max(80),
    company: optionalText(120),
    line1: z.string().trim().min(1, "Address is required").max(200),
    line2: optionalText(200),
    city: z.string().trim().min(1, "City is required").max(120),
    region: optionalText(120),
    postalCode: z.string().trim().min(1, "Postal code is required").max(20),
    country: z
      .string()
      .trim()
      .length(2, "Choose a country")
      .transform((value) => value.toUpperCase()),
    phone: optionalText(40),
  })
  .superRefine((address, context) => {
    if (REGION_REQUIRED.has(address.country) && !address.region) {
      context.addIssue({
        code: "custom",
        path: ["region"],
        message: address.country === "US" ? "State is required" : "State/province is required",
      });
    }
    const rule = POSTAL_PATTERNS[address.country];
    if (rule && !rule.pattern.test(address.postalCode)) {
      context.addIssue({
        code: "custom",
        path: ["postalCode"],
        message: `Enter a valid postal code (e.g. ${rule.example})`,
      });
    }
  });

export type AddressInput = z.input<typeof addressSchema>;

export const paymentProviderSchema = z.enum(CHECKOUT_PAYMENT_PROVIDERS, {
  error: "Choose a payment method",
});

export const createOrderSchema = z.object({
  cartToken: z.string().min(16).max(128),
  /** Stable per checkout attempt; retries reuse it and get the same order back. */
  idempotencyKey: z.string().min(16).max(128),
  email: emailSchema,
  /** Order contact phone. Optional at the service level for back-office/test use. */
  phone: phoneSchema.optional(),
  shippingAddress: addressSchema,
  /** Omit to bill to the shipping address. */
  billingAddress: addressSchema.optional(),
  shippingMethodCode: z.string().min(1).max(40),
  paymentProvider: paymentProviderSchema.optional(),
  customerNote: optionalText(500),
  acceptsMarketing: z.boolean().default(false),
});

export type CreateOrderInput = z.input<typeof createOrderSchema>;

/**
 * What the checkout form submits. Shared by the browser (UX validation) and
 * the Server Action (authoritative). Contains no prices or totals at all:
 * the server derives every amount from the cart in the database.
 */
export const checkoutDetailsSchema = z
  .object({
    email: emailSchema,
    phone: phoneSchema,
    acceptsMarketing: z.boolean(),
    shippingAddress: addressSchema,
    billingSameAsShipping: z.boolean(),
    billingAddress: addressSchema.optional(),
    shippingMethodCode: z.string().min(1, "Choose a shipping method").max(40),
    paymentProvider: paymentProviderSchema,
    customerNote: optionalText(500),
  })
  .superRefine((form, context) => {
    if (!form.billingSameAsShipping && !form.billingAddress) {
      context.addIssue({
        code: "custom",
        path: ["billingAddress"],
        message: "Enter a billing address",
      });
    }
  });

export type CheckoutDetailsInput = z.input<typeof checkoutDetailsSchema>;
export type CheckoutDetails = z.output<typeof checkoutDetailsSchema>;

export const startCheckoutSchema = z.object({
  /** Client-generated id for this attempt; the server scopes it to the cart. */
  attemptId: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, "Invalid checkout attempt"),
  details: checkoutDetailsSchema,
});

/** Inputs for a live checkout quote: only what changes shipping and tax. */
export const checkoutQuoteSchema = z.object({
  country: z.string().trim().length(2).toUpperCase().optional(),
  region: z.string().trim().max(120).optional(),
  shippingMethodCode: z.string().max(40).optional(),
  email: z.string().trim().max(254).optional(),
});

export const discountCodeSchema = z
  .string({ error: "Enter a discount code" })
  .trim()
  .min(1, "Enter a discount code")
  .max(40, "That code is too long");

export const cartLineInputSchema = z.object({
  variantId: idSchema,
  quantity: z.number().int().min(0).max(100),
});
