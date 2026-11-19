"use server";

import { afterResponse } from "@/lib/observability/after-response";
import { logger } from "@/lib/observability/logger";
import { readCartToken } from "@/lib/cart/cookie";
import { getCartSnapshot, type CartSnapshot } from "@/lib/cart/snapshot";
import { isShippableCountry } from "@/lib/checkout/rules";
import { prisma } from "@/lib/db/prisma";
import { hashToken } from "@/lib/security/tokens";
import { createOrderFromCart } from "@/lib/services/checkout";
import { isDomainError } from "@/lib/services/errors";
import { sweepExpiredCheckouts } from "@/lib/services/maintenance";
import { cancelOrder } from "@/lib/services/orders";
import { findOwnedOrder, ORDER_TOKEN_PATTERN } from "@/lib/checkout/ownership";
import {
  availableProviders,
  closeStalePaymentSessions,
  startStripePayment,
} from "@/lib/services/payments";
import { getSetting } from "@/lib/services/settings";
import { checkoutQuoteSchema, startCheckoutSchema } from "@/lib/validations/checkout";

const ORDER_TOKEN = ORDER_TOKEN_PATTERN;

export type CheckoutQuoteResult =
  { ok: true; summary: CartSnapshot; shippable: boolean } | { ok: false; error: string };

/**
 * Live order summary for the checkout form. Only the destination and the
 * chosen shipping method are accepted; everything else, prices included, is
 * read from the cart in the database.
 */
export async function getCheckoutQuoteAction(input: unknown): Promise<CheckoutQuoteResult> {
  const parsed = checkoutQuoteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid address" };
  const { country, region, shippingMethodCode, email } = parsed.data;

  const shipping = await getSetting("shipping");
  const shippable = country ? isShippableCountry(shipping, country) : true;
  const summary = await getCartSnapshot(await readCartToken(), {
    destination: country && shippable ? { country, region } : null,
    shippingMethodCode,
    email: email && email.includes("@") ? email : undefined,
  });
  return { ok: true, summary, shippable };
}

/** What the payment step needs about the order the server just created. */
export type CheckoutOrder = {
  token: string;
  number: number;
  total: number;
  currency: string;
  /** When the stock hold ends (ISO). */
  expiresAt: string | null;
};

export type StartCheckoutResult =
  | { ok: true; order: CheckoutOrder }
  | {
      ok: false;
      error: string;
      /** Field paths (e.g. "shippingAddress.postalCode") with messages. */
      fieldErrors?: Record<string, string>;
      /** Fresh server summary when the bag changed (stock, prices, discount). */
      summary?: CartSnapshot;
    };

const CHECKOUT_ERRORS: Record<string, string> = {
  OUT_OF_STOCK:
    "Some items in your bag just sold out or are short on stock. Review your bag below.",
  UNAVAILABLE: "An item in your bag is no longer available.",
  NOT_FOUND: "Your bag has expired. Add your items again to check out.",
};

/**
 * Creates a PENDING order from the cart, before any payment provider is
 * contacted. Inside one transaction the server re-prices every line,
 * re-validates stock and the discount, applies destination shipping and tax
 * rules, and reserves stock until `checkout.reservationMinutes` from now.
 *
 * Idempotent: the browser sends a random attempt id, scoped here to the cart
 * token. A double submit or network retry returns the same order instead of
 * creating (and reserving) a second one.
 */
export async function startCheckoutAction(input: unknown): Promise<StartCheckoutResult> {
  const parsed = startCheckoutSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const path = issue.path.filter((key) => key !== "details").join(".");
      fieldErrors[path] ??= issue.message;
    }
    return { ok: false, error: "Check the highlighted fields.", fieldErrors };
  }
  const { attemptId, details: form } = parsed.data;

  const token = await readCartToken();
  if (!token) return { ok: false, error: CHECKOUT_ERRORS.NOT_FOUND ?? "Your bag has expired." };
  // Don't hold anyone's stock for a payment that can't be taken.
  if ((await availableProviders()).length === 0) {
    return { ok: false, error: "Payments aren't available right now. Please try again later." };
  }

  try {
    await sweepExpiredCheckouts();
    const order = await createOrderFromCart({
      cartToken: token,
      idempotencyKey: hashToken(`${token}:${attemptId}`),
      email: form.email,
      phone: form.phone,
      acceptsMarketing: form.acceptsMarketing,
      shippingAddress: { ...form.shippingAddress, phone: form.phone },
      billingAddress: form.billingSameAsShipping ? undefined : form.billingAddress,
      shippingMethodCode: form.shippingMethodCode,
      paymentProvider: form.paymentProvider,
      customerNote: form.customerNote,
    });
    // A previous attempt from this bag was superseded: make sure it can't be
    // paid. Provider calls, so after the response; the order itself is final.
    afterResponse(() =>
      closeStalePaymentSessions().catch((error: unknown) =>
        logger.error("[checkout] closing superseded sessions failed", error),
      ),
    );
    const placed = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      select: {
        publicToken: true,
        orderNumber: true,
        total: true,
        currency: true,
        expiresAt: true,
      },
    });
    return {
      ok: true,
      order: {
        token: placed.publicToken,
        number: placed.orderNumber,
        total: placed.total,
        currency: placed.currency,
        expiresAt: placed.expiresAt?.toISOString() ?? null,
      },
    };
  } catch (error) {
    if (!isDomainError(error)) {
      logger.error("[checkout] start failed", error);
      return { ok: false, error: "We couldn't start checkout. Please try again." };
    }
    const field = typeof error.details?.field === "string" ? error.details.field : null;
    const summary = await getCartSnapshot(token, {
      destination: {
        country: form.shippingAddress.country,
        region: form.shippingAddress.region,
      },
      shippingMethodCode: form.shippingMethodCode,
      email: form.email,
    });
    return {
      ok: false,
      error: CHECKOUT_ERRORS[error.code] ?? error.message,
      fieldErrors: field ? { [field]: error.message } : undefined,
      summary,
    };
  }
}

export type CancelCheckoutResult = { ok: true } | { ok: false; error: string };

/**
 * Abandons an unpaid checkout and releases its stock immediately. Only the
 * browser holding the cart that started the checkout may cancel it.
 */
export async function cancelCheckoutAction(publicToken: unknown): Promise<CancelCheckoutResult> {
  if (typeof publicToken !== "string" || !ORDER_TOKEN.test(publicToken)) {
    return { ok: false, error: "Order not found." };
  }
  const cartToken = await readCartToken();
  const order = await prisma.order.findUnique({
    where: { publicToken },
    select: { id: true, status: true, paymentStatus: true, cart: { select: { token: true } } },
  });
  if (!order || !cartToken || order.cart?.token !== cartToken) {
    return { ok: false, error: "Order not found." };
  }
  if (order.status !== "PENDING" || order.paymentStatus !== "UNPAID") {
    return { ok: false, error: "This checkout can no longer be cancelled." };
  }
  try {
    await cancelOrder({
      orderId: order.id,
      reason: "Checkout cancelled by shopper",
      actor: { actorType: "CUSTOMER" },
      reservationOutcome: "RELEASED",
    });
    await closeStalePaymentSessions().catch(() => null);
    return { ok: true };
  } catch (error) {
    if (isDomainError(error)) return { ok: false, error: error.message };
    logger.error("[checkout] cancel failed", error);
    return { ok: false, error: "We couldn't cancel this checkout. Please try again." };
  }
}

// -----------------------------------------------------------------------------
// Payment step
// -----------------------------------------------------------------------------

const NOT_YOURS = "We couldn't find your checkout. Start again from your bag.";

const PAYMENT_ERRORS: Record<string, string> = {
  UNAVAILABLE: "That payment method isn't available right now. Try another one.",
};

function paymentError(error: unknown, fallback: string) {
  if (isDomainError(error)) return PAYMENT_ERRORS[error.code] ?? error.message;
  logger.error("[checkout] payment step failed", error);
  return fallback;
}

export type StripePaymentResult =
  { ok: true; clientSecret: string; returnUrl: string } | { ok: false; error: string };

/**
 * Opens the Stripe Checkout Session for the shopper's pending order and
 * returns the client secret for the Payment Element. Amounts come from the
 * order on the server.
 */
export async function startStripePaymentAction(publicToken: unknown): Promise<StripePaymentResult> {
  const order = await findOwnedOrder(publicToken);
  if (!order) return { ok: false, error: NOT_YOURS };
  try {
    const session = await startStripePayment(order.id);
    return {
      ok: true,
      clientSecret: session.clientSecret,
      returnUrl: `/orders/${order.publicToken}?session_id=${session.sessionId}`,
    };
  } catch (error) {
    return {
      ok: false,
      error: paymentError(error, "Card payment couldn't start. Please try again."),
    };
  }
}
