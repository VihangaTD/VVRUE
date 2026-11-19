import "server-only";

import { Resend } from "resend";

import { env } from "@/lib/env";
import { isProductionDeployment } from "@/lib/env-production";
import { claimEmailSend, markEmailFailed, markEmailSent } from "@/lib/services/email-events";

export type EmailMessage = {
  /** One logical email, e.g. "order-confirmation:<orderId>". Also Resend's idempotency key. */
  idempotencyKey: string;
  template: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  orderId?: string;
  subscriberId?: string;
  replyTo?: string;
  headers?: Record<string, string>;
};

export type SendResult =
  | { status: "sent"; providerMessageId: string }
  | { status: "duplicate" }
  | { status: "not_configured" };

/**
 * A send that didn't go through. `permanent` failures (invalid address,
 * unverified sender, bad API key) won't succeed by retrying; transient ones
 * (network, rate limit, provider outage) are retried with backoff.
 */
export class EmailDeliveryError extends Error {
  constructor(
    message: string,
    readonly permanent: boolean,
  ) {
    super(message);
    this.name = "EmailDeliveryError";
  }
}

let client: Resend | null = null;

function getClient() {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) return null;
  client ??= new Resend(env.RESEND_API_KEY);
  return client;
}

/** The Resend client for account checks (domains); null when not configured. */
export function resendClient() {
  return getClient();
}

export function isEmailConfigured() {
  return Boolean(env.RESEND_API_KEY && env.EMAIL_FROM);
}

/** Resend errors that a later retry can fix. Everything else is permanent. */
const TRANSIENT_ERRORS = new Set([
  "rate_limit_exceeded",
  "daily_quota_exceeded",
  "monthly_quota_exceeded",
  "concurrent_idempotent_requests",
  "application_error",
  "internal_server_error",
]);

export function isTransientResendError(error: { name?: string; statusCode?: number | null }) {
  if (error.name && TRANSIENT_ERRORS.has(error.name)) return true;
  const status = error.statusCode ?? 0;
  return status === 429 || status >= 500;
}

/**
 * In development/test, every email goes to EMAIL_TEST_RECIPIENT instead.
 * Never on a production deployment (env validation refuses it there too).
 */
function routeRecipient(message: EmailMessage) {
  const testRecipient = isProductionDeployment() ? undefined : env.EMAIL_TEST_RECIPIENT;
  if (!testRecipient || testRecipient.toLowerCase() === message.to.toLowerCase()) {
    return { to: message.to, subject: message.subject };
  }
  return { to: testRecipient, subject: `[test → ${message.to}] ${message.subject}` };
}

/**
 * Sends a transactional email exactly once per idempotency key, logging every
 * attempt in EmailEvent. Returns `duplicate` when it was already sent (or is
 * being sent), and `not_configured` (recording the failure) when Resend
 * credentials are missing. It never pretends to have sent; a provider error
 * throws EmailDeliveryError.
 */
export async function sendEmail(message: EmailMessage): Promise<SendResult> {
  const routed = routeRecipient(message);
  const claim = await claimEmailSend({
    idempotencyKey: message.idempotencyKey,
    template: message.template,
    toEmail: routed.to,
    subject: routed.subject,
    orderId: message.orderId,
    subscriberId: message.subscriberId,
  });
  if (!claim.shouldSend) return { status: "duplicate" };

  const resend = getClient();
  if (!resend || !env.EMAIL_FROM) {
    await markEmailFailed(claim.id, "Email provider not configured (RESEND_API_KEY / EMAIL_FROM)");
    return { status: "not_configured" };
  }

  let failure: EmailDeliveryError;
  try {
    const { data, error } = await resend.emails.send(
      {
        from: env.EMAIL_FROM,
        to: routed.to,
        subject: routed.subject,
        html: message.html,
        text: message.text,
        replyTo: message.replyTo,
        headers: message.headers,
      },
      // Resend drops a repeated key within 24 hours, so a retry after a lost
      // response can never deliver the same email twice.
      { idempotencyKey: message.idempotencyKey },
    );
    if (data && !error) {
      await markEmailSent(claim.id, data.id);
      return { status: "sent", providerMessageId: data.id };
    }
    failure = new EmailDeliveryError(
      error?.message ?? "Resend returned no message id",
      error ? !isTransientResendError(error) : false,
    );
  } catch (error) {
    // Network failures and timeouts: worth retrying.
    failure = new EmailDeliveryError(
      error instanceof Error ? error.message : "Couldn't reach Resend",
      false,
    );
  }
  await markEmailFailed(
    claim.id,
    failure.permanent ? failure.message : `Transient: ${failure.message}`,
  );
  throw failure;
}
