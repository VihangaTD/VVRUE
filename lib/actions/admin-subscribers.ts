"use server";

import { z } from "zod";

import { adminAction } from "@/lib/auth/admin-action";
import { DomainError } from "@/lib/services/errors";
import { unsubscribeSubscriberById } from "@/lib/services/newsletter";
import { idSchema } from "@/lib/validations/common";

/**
 * Unsubscribes someone on their request. There is deliberately no way for
 * staff to add or re-subscribe people: subscriptions need the person's own
 * consent through the signup form.
 */
export const unsubscribeSubscriberAction = adminAction(
  z.object({ id: idSchema }),
  async ({ id }, { audit }) => {
    const subscriber = await unsubscribeSubscriberById(id);
    if (!subscriber) throw new DomainError("NOT_FOUND", "Subscriber not found.");
    await audit({
      action: "subscriber.unsubscribe",
      entityType: "subscriber",
      entityId: id,
      summary: `Unsubscribed ${subscriber.email}`,
    });
    return { status: subscriber.status };
  },
  { roles: ["OWNER", "ADMIN"] },
);
