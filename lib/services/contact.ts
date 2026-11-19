import "server-only";

import { prisma } from "@/lib/db/prisma";
import { formatOrderNumber, parseOrderNumber } from "@/lib/format/order-status";
import { enqueueOutboxEvent, OUTBOX_EVENT } from "@/lib/services/outbox";
import { contactMessageSchema, type ContactMessageInput } from "@/lib/validations/contact";

/**
 * Stores a contact form message and queues the store notification in the
 * same transaction: the message is kept even if the email can't be sent yet.
 */
export async function submitContactMessage(raw: ContactMessageInput, meta: { ipHash?: string }) {
  const input = contactMessageSchema.parse(raw);
  const orderNumber = input.orderNumber ? parseOrderNumber(input.orderNumber) : null;
  return prisma.$transaction(async (tx) => {
    const message = await tx.contactMessage.create({
      data: {
        name: input.name,
        email: input.email,
        topic: input.topic,
        orderNumber: orderNumber ? formatOrderNumber(orderNumber) : null,
        message: input.message,
        ipHash: meta.ipHash,
      },
    });
    await enqueueOutboxEvent(tx, {
      type: OUTBOX_EVENT.CONTACT_SUBMITTED,
      aggregateType: "contact",
      aggregateId: message.id,
      dedupeKey: `${OUTBOX_EVENT.CONTACT_SUBMITTED}:${message.id}`,
      payload: { topic: input.topic },
    });
    return message;
  });
}
