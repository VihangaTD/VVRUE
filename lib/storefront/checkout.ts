import "server-only";

import { cacheLife, cacheTag } from "next/cache";

import type { CheckoutOrder } from "@/lib/actions/checkout";
import { CACHE_TAGS } from "@/lib/cache-tags";
import { isShippableCountry } from "@/lib/checkout/rules";
import { prisma } from "@/lib/db/prisma";
import { paypalClientId, paypalSdkEnvironment } from "@/lib/payments/paypal";
import { stripePublishableKey } from "@/lib/payments/stripe";
import { availableProviders } from "@/lib/services/payments";
import { getSettings } from "@/lib/services/settings";
import type { CheckoutDetailsInput } from "@/lib/validations/checkout";

export type CheckoutConfig = Awaited<ReturnType<typeof getCheckoutConfig>>;

/**
 * Store rules the checkout needs: where we ship, and which payment providers
 * can take money right now (enabled in Settings and with keys on the server).
 * Only public keys are included.
 */
export async function getCheckoutConfig() {
  "use cache";
  cacheLife("minutes");
  cacheTag(CACHE_TAGS.settings);

  const [{ shipping, checkout, store }, providers] = await Promise.all([
    getSettings(["shipping", "checkout", "store"] as const),
    availableProviders(),
  ]);
  const regionNames = new Intl.DisplayNames(["en"], { type: "region" });
  return {
    countries: shipping.allowedCountries
      .filter((code) => isShippableCountry(shipping, code))
      .map((code) => ({ code, name: regionNames.of(code) ?? code })),
    providers,
    currency: shipping.currency,
    stripePublishableKey: providers.includes("STRIPE") ? stripePublishableKey() : null,
    paypalClientId: providers.includes("PAYPAL") ? paypalClientId() : null,
    paypalEnvironment: paypalSdkEnvironment(),
    reservationMinutes: checkout.reservationMinutes,
    supportEmail: store.supportEmail,
  };
}

export type ResumableCheckout = { order: CheckoutOrder; details: CheckoutDetailsInput };

/**
 * A checkout this bag already started and can still pay (unpaid, hold not
 * expired), so returning to /checkout picks up at the payment step.
 */
export async function getResumableCheckout(
  cartToken: string | null,
): Promise<ResumableCheckout | null> {
  if (!cartToken) return null;
  const order = await prisma.order.findFirst({
    where: {
      cart: { token: cartToken, status: "ACTIVE" },
      status: "PENDING",
      paymentStatus: { in: ["UNPAID", "FAILED"] },
      expiresAt: { gt: new Date() },
    },
    include: {
      addresses: true,
      items: { select: { variantId: true, quantity: true } },
      cart: {
        select: { discountCode: true, items: { select: { variantId: true, quantity: true } } },
      },
    },
  });
  if (!order?.cart) return null;
  // Only resume if the bag still matches what's being paid for; otherwise the
  // next "Continue to payment" replaces this order with one for the new bag.
  const key = (lines: Array<{ variantId: string | null; quantity: number }>) =>
    lines
      .map((line) => `${line.variantId}:${line.quantity}`)
      .sort()
      .join(",");
  if (
    key(order.items) !== key(order.cart.items) ||
    (order.cart.discountCode ?? null) !== (order.discountCode ?? null)
  ) {
    return null;
  }
  const address = (type: "SHIPPING" | "BILLING") => {
    const row = order.addresses.find((entry) => entry.type === type);
    return row
      ? {
          firstName: row.firstName,
          lastName: row.lastName,
          company: row.company ?? "",
          line1: row.line1,
          line2: row.line2 ?? "",
          city: row.city,
          region: row.region ?? "",
          postalCode: row.postalCode,
          country: row.country,
          phone: row.phone ?? "",
        }
      : undefined;
  };
  const shipping = address("SHIPPING");
  const storedBilling = address("BILLING");
  if (!shipping) return null;
  // Billing is stored as a copy of shipping when the shopper ticked "same as delivery".
  const billing =
    storedBilling && JSON.stringify(storedBilling) !== JSON.stringify(shipping)
      ? storedBilling
      : undefined;
  return {
    order: {
      token: order.publicToken,
      number: order.orderNumber,
      total: order.total,
      currency: order.currency,
      expiresAt: order.expiresAt?.toISOString() ?? null,
    },
    details: {
      email: order.email,
      phone: order.phone ?? "",
      acceptsMarketing: false,
      shippingAddress: shipping,
      billingSameAsShipping: !billing,
      ...(billing ? { billingAddress: billing } : {}),
      shippingMethodCode: order.shippingMethodCode ?? "",
      paymentProvider: order.paymentProvider ?? "STRIPE",
      customerNote: order.customerNote ?? "",
    },
  };
}
