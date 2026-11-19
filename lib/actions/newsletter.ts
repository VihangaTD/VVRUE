"use server";

import { headers } from "next/headers";
import { z } from "zod";

import { logger } from "@/lib/observability/logger";
import { sendEmail } from "@/lib/email/send";
import { getEmailBrand } from "@/lib/email/brand";
import { renderEmail } from "@/lib/email/render";
import { env } from "@/lib/env";
import { hashToken } from "@/lib/security/tokens";
import {
  confirmNewsletterSubscription,
  subscribeToNewsletter,
  unsubscribeFromNewsletter,
} from "@/lib/services/newsletter";
import { hitRateLimit } from "@/lib/services/rate-limit";
import { getSetting } from "@/lib/services/settings";
import { emailSchema } from "@/lib/validations/common";
import { NEWSLETTER_CONSENT_VERSION } from "@/lib/validations/newsletter";

export type NewsletterState =
  | { status: "idle" }
  | { status: "success"; message: string; devNote?: string }
  | {
      status: "error";
      message: string;
      fieldError?: string;
      consentError?: string;
      /** The typed email, so the form can be refilled (React resets it after submit). */
      email?: string;
    };

const subscribeSchema = z.object({
  email: emailSchema,
  source: z
    .string()
    .trim()
    .max(40)
    .regex(/^[a-z0-9-]+$/)
    .catch("website"),
  /** Honeypot: humans never see or fill this field. */
  company: z.string().max(200).optional(),
});

const CHECK_INBOX = "Almost there — check your inbox and confirm your subscription.";

export async function subscribeToNewsletterAction(
  _previous: NewsletterState,
  formData: FormData,
): Promise<NewsletterState> {
  const typed = typeof formData.get("email") === "string" ? String(formData.get("email")) : "";
  const parsed = subscribeSchema.safeParse({
    email: formData.get("email"),
    source: formData.get("source"),
    company: formData.get("company") ?? undefined,
  });
  if (!parsed.success) {
    return {
      status: "error",
      message: "Enter a valid email address.",
      fieldError: "Enter a valid email address.",
      email: typed,
    };
  }
  // Consent is explicit: an unticked box never subscribes anyone.
  if (formData.get("consent") !== "yes") {
    return {
      status: "error",
      message: "Tick the box to confirm you'd like our emails.",
      consentError: "Tick the box to confirm you'd like our emails.",
      email: typed,
    };
  }
  // Bots that fill the honeypot get the same response but nothing is stored.
  if (parsed.data.company) return { status: "success", message: CHECK_INBOX };

  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const ipHash = hashToken(`newsletter:${ip}`);
  const limit = await hitRateLimit(`newsletter:ip:${ipHash}`, { limit: 11, windowMs: 60 * 60_000 });
  if (limit.count > 10) {
    return {
      status: "error",
      message: "Too many signups from here. Please try again later.",
      email: typed,
    };
  }

  try {
    const { doubleOptIn } = await getSetting("newsletter");
    const result = await subscribeToNewsletter(parsed.data.email, parsed.data.source, {
      doubleOptIn,
      consentVersion: NEWSLETTER_CONSENT_VERSION,
      ipHash,
    });
    if (result.status === "subscribed") {
      return { status: "success", message: "You're on the list. See you at the next drop." };
    }
    if (result.status === "already_subscribed") {
      return {
        status: "success",
        message: "You're already on the list. See you at the next drop.",
      };
    }
    // Within the throttle window: reassure, but never send another email.
    if (result.status === "recently_requested") return { status: "success", message: CHECK_INBOX };

    const confirmUrl = new URL(
      `/newsletter/confirm?token=${result.confirmToken}`,
      env.NEXT_PUBLIC_SITE_URL,
    ).toString();
    const unsubscribeUrl = new URL(
      `/newsletter/unsubscribe?token=${result.unsubscribeToken}`,
      env.NEXT_PUBLIC_SITE_URL,
    ).toString();
    const email = await renderEmail("newsletter-confirm", {
      brand: await getEmailBrand(),
      confirmUrl,
      unsubscribeUrl,
    });

    const sent = await sendEmail({
      idempotencyKey: `newsletter-confirm:${result.subscriberId}:${hashToken(result.confirmToken).slice(0, 16)}`,
      template: "newsletter-confirm",
      to: parsed.data.email,
      subject: email.subject,
      html: email.html,
      text: email.text,
      subscriberId: result.subscriberId,
      headers: {
        "List-Unsubscribe": `<${new URL(`/api/newsletter/unsubscribe?token=${result.unsubscribeToken}`, env.NEXT_PUBLIC_SITE_URL).toString()}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
    });

    if (sent.status === "not_configured") {
      if (env.NODE_ENV === "development") {
        logger.warn(
          `[newsletter] Email not configured. Confirmation link for ${parsed.data.email}: ${confirmUrl}`,
        );
        return {
          status: "success",
          message: CHECK_INBOX,
          devNote:
            "Development: email isn't configured, so the confirmation link was written to the server console.",
        };
      }
      logger.error(
        "[newsletter] RESEND_API_KEY / EMAIL_FROM missing; confirmation email not sent.",
      );
      return {
        status: "error",
        message: "We couldn't send the confirmation email right now. Please try again later.",
      };
    }
    return { status: "success", message: CHECK_INBOX };
  } catch (error) {
    logger.error("[newsletter] subscribe failed", error);
    return { status: "error", message: "Something went wrong. Please try again." };
  }
}

export type TokenActionState = { status: "idle" | "success" | "invalid" | "error" };

const tokenSchema = z.string().min(16).max(128);

export async function confirmNewsletterAction(
  _previous: TokenActionState,
  formData: FormData,
): Promise<TokenActionState> {
  const token = tokenSchema.safeParse(formData.get("token"));
  if (!token.success) return { status: "invalid" };
  try {
    return { status: (await confirmNewsletterSubscription(token.data)) ? "success" : "invalid" };
  } catch (error) {
    logger.error("[newsletter] confirm failed", error);
    return { status: "error" };
  }
}

export async function unsubscribeNewsletterAction(
  _previous: TokenActionState,
  formData: FormData,
): Promise<TokenActionState> {
  const token = tokenSchema.safeParse(formData.get("token"));
  if (!token.success) return { status: "invalid" };
  try {
    return { status: (await unsubscribeFromNewsletter(token.data)) ? "success" : "invalid" };
  } catch (error) {
    logger.error("[newsletter] unsubscribe failed", error);
    return { status: "error" };
  }
}
