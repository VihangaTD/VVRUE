"use server";

import { headers } from "next/headers";

import { logger } from "@/lib/observability/logger";
import { hashToken } from "@/lib/security/tokens";
import { submitContactMessage } from "@/lib/services/contact";
import { dispatchNotificationsNow } from "@/lib/services/notifications";
import { hitRateLimit } from "@/lib/services/rate-limit";
import { contactMessageSchema } from "@/lib/validations/contact";

export type ContactState =
  | { status: "idle" }
  | { status: "success"; message: string }
  | {
      status: "error";
      message: string;
      fieldErrors?: Record<string, string>;
      /** What the shopper typed, so the form can be refilled (React resets it after submit). */
      values?: Record<string, string>;
    };

const HOUR = 60 * 60_000;

/**
 * Public contact form. Validated on the server, rate limited per IP and per
 * email, with a honeypot for bots. The message is saved before any email is
 * attempted, so "sent" always means "received by us".
 */
export async function submitContactAction(
  _previous: ContactState,
  formData: FormData,
): Promise<ContactState> {
  const field = (name: string) => {
    const value = formData.get(name);
    return typeof value === "string" ? value : undefined;
  };
  // Bots fill the hidden field; they get the same answer and nothing is stored.
  if (field("company")) {
    return { status: "success", message: "Thanks, your message is in. We'll reply by email." };
  }
  const values = Object.fromEntries(
    ["name", "email", "topic", "orderNumber", "message"].map((key) => [key, field(key) ?? ""]),
  );
  const parsed = contactMessageSchema.safeParse({
    name: field("name"),
    email: field("email"),
    topic: field("topic"),
    orderNumber: field("orderNumber"),
    message: field("message"),
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] ??= issue.message;
    return { status: "error", message: "Check the highlighted fields.", fieldErrors, values };
  }

  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const ipHash = hashToken(`contact:${ip}`);
  const [byIp, byEmail] = await Promise.all([
    hitRateLimit(`contact:ip:${ipHash}`, { limit: 6, windowMs: HOUR }),
    hitRateLimit(`contact:email:${hashToken(parsed.data.email.toLowerCase())}`, {
      limit: 4,
      windowMs: HOUR,
    }),
  ]);
  if (byIp.count > 5 || byEmail.count > 3) {
    return {
      status: "error",
      message: "You've sent a few messages already. Please wait a little before sending another.",
      values,
    };
  }

  try {
    const message = await submitContactMessage(parsed.data, { ipHash });
    await dispatchNotificationsNow({ aggregateId: message.id });
    return {
      status: "success",
      message: `Thanks, ${parsed.data.name.split(" ")[0]}. Your message is in and we'll reply to ${parsed.data.email}, usually within 1–2 business days.`,
    };
  } catch (error) {
    logger.error("[contact] submit failed", error);
    return {
      status: "error",
      message: "We couldn't send your message. Please try again.",
      values,
    };
  }
}
