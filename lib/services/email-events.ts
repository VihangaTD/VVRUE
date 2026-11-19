import "server-only";

import { prisma } from "@/lib/db/prisma";
import type { DbClient } from "@/lib/db/types";
import type { EmailStatus } from "@/lib/generated/prisma/enums";
import { isUniqueConstraintError } from "@/lib/services/errors";

export type EmailClaim =
  { shouldSend: true; id: string } | { shouldSend: false; id: string; status: EmailStatus };

/** A QUEUED claim older than this belonged to a send that crashed mid-way. */
const STALE_CLAIM_MS = 10 * 60_000;

/**
 * Claims the right to send one logical email (e.g. the confirmation for one
 * order). A second claim with the same key returns `shouldSend: false`
 * unless the earlier attempt failed (or was abandoned mid-send), so retries
 * never double-send. Every claim that proceeds counts as an attempt.
 */
export async function claimEmailSend(
  input: {
    idempotencyKey: string;
    template: string;
    toEmail: string;
    subject: string;
    orderId?: string;
    subscriberId?: string;
  },
  db: DbClient = prisma,
): Promise<EmailClaim> {
  try {
    const event = await db.emailEvent.create({
      data: { ...input, status: "QUEUED", attempts: 1, lastAttemptAt: new Date() },
    });
    return { shouldSend: true, id: event.id };
  } catch (error) {
    if (!isUniqueConstraintError(error)) throw error;
  }
  const existing = await db.emailEvent.findUniqueOrThrow({
    where: { idempotencyKey: input.idempotencyKey },
  });
  const abandoned =
    existing.status === "QUEUED" &&
    (existing.lastAttemptAt ?? existing.createdAt).getTime() < Date.now() - STALE_CLAIM_MS;
  if (existing.status === "FAILED" || abandoned) {
    // Conditional update: of two concurrent retries, only one wins the claim.
    const { count } = await db.emailEvent.updateMany({
      where: { id: existing.id, status: existing.status, attempts: existing.attempts },
      data: {
        status: "QUEUED",
        error: null,
        toEmail: input.toEmail,
        subject: input.subject,
        attempts: { increment: 1 },
        lastAttemptAt: new Date(),
      },
    });
    if (count === 1) return { shouldSend: true, id: existing.id };
  }
  return { shouldSend: false, id: existing.id, status: existing.status };
}

export async function markEmailSent(id: string, providerMessageId: string, db: DbClient = prisma) {
  return db.emailEvent.update({
    where: { id },
    data: { status: "SENT", providerMessageId, sentAt: new Date() },
  });
}

export async function markEmailFailed(id: string, error: unknown, db: DbClient = prisma) {
  const message = error instanceof Error ? error.message : String(error);
  return db.emailEvent.update({
    where: { id },
    data: { status: "FAILED", error: message.slice(0, 2000) },
  });
}

/** Applies delivery events from the provider (delivered, bounced, complained). */
export async function updateEmailStatusByProviderId(
  providerMessageId: string,
  status: Extract<EmailStatus, "DELIVERED" | "BOUNCED" | "COMPLAINED" | "FAILED">,
  details: string | null = null,
  db: DbClient = prisma,
) {
  const { count } = await db.emailEvent.updateMany({
    where: {
      providerMessageId,
      // A late "delivered" never hides a bounce or complaint.
      ...(status === "DELIVERED" ? { status: { notIn: ["BOUNCED", "COMPLAINED"] } } : {}),
    },
    data: { status, ...(details ? { error: details.slice(0, 2000) } : {}) },
  });
  return { changed: count > 0 };
}

type ResendEvent = { type: string; data?: unknown };

/** Maps a verified Resend webhook event onto the EmailEvent it concerns. */
export async function applyResendEvent(event: ResendEvent): Promise<"PROCESSED" | "IGNORED"> {
  const data = (event.data ?? {}) as { email_id?: unknown; bounce?: { message?: unknown } };
  const providerMessageId = typeof data.email_id === "string" ? data.email_id : null;
  if (!providerMessageId) return "IGNORED";
  const status = (
    {
      "email.delivered": "DELIVERED",
      "email.bounced": "BOUNCED",
      "email.complained": "COMPLAINED",
      "email.failed": "FAILED",
      "email.suppressed": "FAILED",
    } as const
  )[event.type];
  if (!status) return "IGNORED";
  const details =
    status === "BOUNCED" && typeof data.bounce?.message === "string"
      ? `Bounced: ${data.bounce.message}`
      : status === "FAILED"
        ? `Resend reported ${event.type.replace("email.", "")}`
        : null;
  const { changed } = await updateEmailStatusByProviderId(providerMessageId, status, details);
  return changed ? "PROCESSED" : "IGNORED";
}
