import { CircleAlert, CircleCheck, Clock, Loader2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";

import { logger } from "@/lib/observability/logger";
import { CancelCheckoutButton, HoldCountdown } from "@/components/checkout/order-actions";
import { Container } from "@/components/shared/container";
import { MediaImage } from "@/components/shared/media-image";
import { Button } from "@/components/ui/button";
import { readCartToken } from "@/lib/cart/cookie";
import { prisma } from "@/lib/db/prisma";
import { formatPrice } from "@/lib/format/currency";
import { formatOrderNumber } from "@/lib/format/order-status";
import { sweepExpiredCheckouts } from "@/lib/services/maintenance";
import { getOrderByPublicToken } from "@/lib/services/orders";
import { isDomainError } from "@/lib/services/errors";
import { capturePayPalReturn, syncStripeSession } from "@/lib/services/payments";
import { isOrderOwnedByCart } from "@/lib/storefront/orders";

export const metadata: Metadata = {
  title: "Your order",
  robots: { index: false, follow: false },
  // The URL carries a private token; never send it to other sites.
  referrer: "no-referrer",
};

const PROVIDER_NAMES = { STRIPE: "Stripe", PAYPAL: "PayPal" } as const;

type Order = NonNullable<Awaited<ReturnType<typeof getOrderByPublicToken>>>;

/** Where an order stands for the shopper, judged at request time. */
function orderPhase(order: Order): "holding" | "processing" | "ended" | "placed" {
  if (order.status === "PENDING" && order.paymentStatus === "PENDING") return "processing";
  const unpaidPending =
    order.status === "PENDING" &&
    (order.paymentStatus === "UNPAID" || order.paymentStatus === "FAILED");
  if (unpaidPending) {
    return order.expiresAt && order.expiresAt.getTime() > Date.now() ? "holding" : "ended";
  }
  return order.status === "CANCELLED" ? "ended" : "placed";
}

/**
 * Coming back from Stripe (3-D Secure or a redirect method): ask Stripe
 * directly, server-to-server, whether the session was paid. The webhook does
 * the same; whichever arrives first confirms the order, the other is a no-op.
 */
async function syncReturningPayment(token: string, sessionId: string | undefined) {
  if (!sessionId || !/^cs_[A-Za-z0-9_]{8,250}$/.test(sessionId)) return;
  const payment = await prisma.payment.findUnique({
    where: { provider_providerReference: { provider: "STRIPE", providerReference: sessionId } },
    select: { status: true, order: { select: { publicToken: true } } },
  });
  if (!payment || payment.order.publicToken !== token || payment.status === "SUCCEEDED") return;
  try {
    await syncStripeSession(sessionId);
  } catch (error) {
    // The webhook will still confirm it; show the order as it stands.
    logger.error("[orders] Stripe return sync failed", error);
  }
}

/**
 * PayPal's redirect fallback (when a popup isn't possible) returns here with
 * `?token=<PayPal order id>`. Capture on the server with the same checks as
 * the popup flow; returns a message for the shopper if it didn't go through.
 */
async function captureReturningPayPal(
  token: string,
  paypalOrderId: string | undefined,
): Promise<string | null> {
  if (!paypalOrderId || !/^[A-Z0-9-]{8,64}$/i.test(paypalOrderId)) return null;
  try {
    const outcome = await capturePayPalReturn(token, paypalOrderId);
    if (!outcome) return null;
    if (outcome.state === "retry") {
      return "PayPal declined that funding source, so nothing was charged. Continue to payment to try again.";
    }
    if (outcome.state === "failed") {
      return outcome.message ?? "PayPal couldn't complete the payment. Nothing was charged.";
    }
    return null;
  } catch (error) {
    if (isDomainError(error)) return error.message;
    // The webhook still reconciles a capture that happened; show the order as it stands.
    logger.error("[orders] PayPal return capture failed", error);
    return "We couldn't confirm your PayPal payment yet. Refresh in a moment, or contact us if you were charged.";
  }
}

function Address({ address }: { address: Order["addresses"][number] }) {
  return (
    <address className="text-sm leading-relaxed not-italic">
      {address.firstName} {address.lastName}
      <br />
      {address.company ? (
        <>
          {address.company}
          <br />
        </>
      ) : null}
      {address.line1}
      {address.line2 ? `, ${address.line2}` : ""}
      <br />
      {address.city}
      {address.region ? `, ${address.region}` : ""} {address.postalCode}
      <br />
      {address.country}
    </address>
  );
}

function OrderSummary({ order }: { order: Order }) {
  const shipping = order.addresses.find((address) => address.type === "SHIPPING");
  const billing = order.addresses.find((address) => address.type === "BILLING");
  const money = (amount: number) => formatPrice(amount, order.currency);

  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-16">
      <section aria-labelledby="order-items" className="space-y-6">
        <h2 id="order-items" className="eyebrow">
          Items
        </h2>
        <ul className="divide-y divide-border border-y border-border">
          {order.items.map((item) => (
            <li key={item.id} className="flex gap-4 py-4">
              <div className="relative aspect-[4/5] w-16 shrink-0 bg-muted">
                {item.imageUrl ? (
                  <MediaImage
                    src={item.imageUrl}
                    alt=""
                    fill
                    sizes="64px"
                    className="object-cover"
                  />
                ) : null}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{item.productName}</p>
                <p className="text-xs text-muted-foreground">
                  {item.variantTitle} · Qty {item.quantity}
                </p>
              </div>
              <p className="font-mono text-xs">{money(item.lineTotal)}</p>
            </li>
          ))}
        </ul>
        <div className="grid gap-6 sm:grid-cols-2">
          {shipping ? (
            <div className="space-y-2">
              <h3 className="eyebrow text-muted-foreground">Delivery</h3>
              <Address address={shipping} />
              <p className="text-xs text-muted-foreground">{order.shippingMethodName}</p>
            </div>
          ) : null}
          <div className="space-y-2">
            <h3 className="eyebrow text-muted-foreground">Contact</h3>
            <p className="text-sm break-all">{order.email}</p>
            {order.phone ? <p className="text-sm">{order.phone}</p> : null}
          </div>
          {billing ? (
            <div className="space-y-2">
              <h3 className="eyebrow text-muted-foreground">Billing</h3>
              <Address address={billing} />
            </div>
          ) : null}
        </div>
      </section>

      <aside aria-labelledby="order-totals" className="lg:sticky lg:top-8 lg:self-start">
        <div className="space-y-3 bg-card p-6 text-sm">
          <h2 id="order-totals" className="display text-3xl">
            Totals
          </h2>
          <dl className="space-y-2">
            <div className="flex justify-between gap-4">
              <dt>Subtotal</dt>
              <dd className="font-mono">{money(order.subtotal)}</dd>
            </div>
            {order.discountTotal > 0 ? (
              <div className="flex justify-between gap-4 text-highlight">
                <dt>Discount{order.discountCode ? ` (${order.discountCode})` : ""}</dt>
                <dd className="font-mono">−{money(order.discountTotal)}</dd>
              </div>
            ) : null}
            <div className="flex justify-between gap-4">
              <dt>Shipping</dt>
              <dd className="font-mono">
                {order.shippingTotal === 0 ? "Free" : money(order.shippingTotal)}
              </dd>
            </div>
            {order.taxTotal > 0 ? (
              <div className="flex justify-between gap-4">
                <dt>Tax ({(order.taxRateBps / 100).toFixed(2).replace(/\.?0+$/, "")}%)</dt>
                <dd className="font-mono">{money(order.taxTotal)}</dd>
              </div>
            ) : null}
          </dl>
          <div className="flex items-baseline justify-between border-t border-border pt-3">
            <span className="eyebrow">Total</span>
            <span className="font-mono text-lg">
              <span className="mr-1.5 text-xs text-muted-foreground">{order.currency}</span>
              {money(order.total)}
            </span>
          </div>
        </div>
      </aside>
    </div>
  );
}

async function OrderView({
  token,
  sessionId,
  paypalOrderId,
}: {
  token: string;
  sessionId?: string;
  paypalOrderId?: string;
}) {
  await connection();
  await syncReturningPayment(token, sessionId);
  const returnNotice = await captureReturningPayPal(token, paypalOrderId);
  // Release abandoned holds (throttled) so an expired order shows as such.
  await sweepExpiredCheckouts();

  const [order, cartToken] = await Promise.all([getOrderByPublicToken(token), readCartToken()]);
  if (!order) notFound();
  const canManage = await isOrderOwnedByCart(token, cartToken);
  const confirmationSent =
    (await prisma.emailEvent.count({
      where: {
        order: { publicToken: token },
        template: "order-confirmation",
        status: { in: ["SENT", "DELIVERED"] },
      },
    })) > 0;

  const reference = formatOrderNumber(order.orderNumber);
  const phase = orderPhase(order);
  const holding = phase === "holding";
  const lapsed = phase === "ended" && order.status === "PENDING";
  const provider = order.paymentProvider ? PROVIDER_NAMES[order.paymentProvider] : null;
  const lastTryFailed = order.paymentStatus === "FAILED";

  return (
    <div className="space-y-10">
      <header className="space-y-3">
        <p className="eyebrow text-muted-foreground">Order {reference}</p>
        {holding ? (
          <>
            <h1 className="display text-[clamp(2.75rem,8vw,5rem)]">Awaiting payment</h1>
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <Clock aria-hidden="true" className="size-4" />
              Your items are reserved for{" "}
              {order.expiresAt ? <HoldCountdown expiresAt={order.expiresAt.toISOString()} /> : null}
            </p>
          </>
        ) : phase === "processing" ? (
          <>
            <h1 className="display text-[clamp(2.75rem,8vw,5rem)]">Payment processing</h1>
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2
                aria-hidden="true"
                className="size-4 animate-spin motion-reduce:animate-none"
              />
              {provider ?? "Your payment provider"} is still confirming your payment. Your items
              stay reserved; this page updates when it&apos;s done.
            </p>
          </>
        ) : phase === "ended" ? (
          <>
            <h1 className="display text-[clamp(2.75rem,8vw,5rem)]">
              {lapsed || order.cancelReason === "Checkout expired"
                ? "Checkout expired"
                : "Checkout cancelled"}
            </h1>
            <p className="text-sm text-muted-foreground">
              Nothing was charged and the reserved items were released. Your bag is still saved.
            </p>
            <Button asChild size="lg">
              <Link href="/cart">Return to bag</Link>
            </Button>
          </>
        ) : (
          <>
            <p className="flex items-center gap-2 text-sm text-success">
              <CircleCheck aria-hidden="true" className="size-5" /> Payment received
            </p>
            <h1 className="display text-[clamp(2.75rem,8vw,5rem)]">Thank you</h1>
            <p className="text-sm text-muted-foreground">
              {confirmationSent
                ? `Your order is confirmed. We've emailed a receipt to ${order.email}.`
                : "Your order is confirmed. Keep this page's link to check on it."}
            </p>
          </>
        )}
      </header>

      {holding ? (
        <section
          aria-labelledby="payment-step"
          className="space-y-4 border border-border bg-card p-5 sm:p-6"
        >
          <h2 id="payment-step" className="text-sm font-medium">
            Finish paying {formatPrice(order.total, order.currency)}
          </h2>
          {returnNotice ? (
            <p
              role="alert"
              className="flex gap-3 border-l-2 border-highlight bg-background px-4 py-3 text-sm"
            >
              <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-highlight" />
              <span>{returnNotice}</span>
            </p>
          ) : lastTryFailed ? (
            <div className="flex gap-3 border-l-2 border-highlight bg-background px-4 py-3 text-sm">
              <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-highlight" />
              <p>Your last payment attempt didn&apos;t go through. Nothing was charged.</p>
            </div>
          ) : null}
          {canManage ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <Button asChild size="lg">
                <Link href="/checkout">Continue to payment</Link>
              </Button>
              <CancelCheckoutButton publicToken={token} />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Open checkout on the device you started it on to finish paying.
            </p>
          )}
        </section>
      ) : null}

      <OrderSummary order={order} />
    </div>
  );
}

export default async function OrderPage({ params, searchParams }: PageProps<"/orders/[token]">) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) notFound();
  const query = await searchParams;
  const sessionId = query.session_id;
  // PayPal appends ?token=<PayPal order id>&PayerID=… to the redirect return URL.
  const paypalOrderId = query.token;
  return (
    <Container className="max-w-6xl py-8 sm:py-12">
      <OrderView
        token={token}
        sessionId={typeof sessionId === "string" ? sessionId : undefined}
        paypalOrderId={typeof paypalOrderId === "string" ? paypalOrderId : undefined}
      />
    </Container>
  );
}
