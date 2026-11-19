import { z } from "zod";

import { BRAND } from "@/lib/brand";
import { emailSchema } from "@/lib/validations/common";

/** Storefront contact form (validated again on the server). */
export const CONTACT_TOPICS = [
  "Order question",
  "Sizing & fit",
  "Returns & exchanges",
  "Wholesale & press",
  "Something else",
] as const;

export const contactMessageSchema = z.object({
  name: z.string().trim().min(1, "Enter your name").max(80, "Keep it under 80 characters"),
  email: emailSchema,
  topic: z.enum(CONTACT_TOPICS, { message: "Choose a topic" }),
  orderNumber: z
    .string()
    .trim()
    .max(20)
    .regex(
      /^(?:(?:vvrue|vv)-?)?\d{1,10}$/i,
      `Use the order number from your email, e.g. ${BRAND.orderPrefix}-001042`,
    )
    .optional()
    .or(z.literal("").transform(() => undefined)),
  message: z
    .string()
    .trim()
    .min(10, "Tell us a little more (10+ characters)")
    .max(4000, "Keep it under 4,000 characters"),
});

export type ContactMessageInput = z.input<typeof contactMessageSchema>;
