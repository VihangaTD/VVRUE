"use server";

import { z } from "zod";

import { adminAction } from "@/lib/auth/admin-action";
import { EmailDeliveryError } from "@/lib/email/send";
import { DomainError } from "@/lib/services/errors";
import { retryNotification, sendTestEmail } from "@/lib/services/notifications";
import { emailSchema, idSchema } from "@/lib/validations/common";

/** Retries a failed customer or store notification (emails already sent are never resent). */
export const retryNotificationAction = adminAction(
  z.object({ eventId: idSchema }),
  async ({ eventId }, { audit }) => {
    const result = await retryNotification(eventId);
    if (!result.ok) throw new DomainError("CONFLICT", result.reason);
    await audit({
      action: "notification.retry",
      entityType: "notification",
      entityId: eventId,
      summary: `Retried a notification (${result.status.toLowerCase()})`,
      changes: { status: result.status, error: result.lastError },
    });
    return { status: result.status, error: result.lastError, result: result.result };
  },
);

/** Sends the order confirmation design with sample data, to check the email setup. */
export const sendTestEmailAction = adminAction(
  z.object({ to: emailSchema }),
  async ({ to }, { audit }) => {
    try {
      const result = await sendTestEmail(to);
      if (result.status === "not_configured") {
        throw new DomainError(
          "UNAVAILABLE",
          "Email isn't configured: set RESEND_API_KEY and EMAIL_FROM.",
        );
      }
      await audit({
        action: "email.test",
        entityType: "email",
        summary: `Sent a test email to ${to}`,
      });
      return { status: result.status };
    } catch (error) {
      if (error instanceof EmailDeliveryError) {
        throw new DomainError("UNAVAILABLE", `Resend refused the test email: ${error.message}`);
      }
      throw error;
    }
  },
  { roles: ["OWNER", "ADMIN"] },
);
