import { ArrowLeft, CircleAlert, Download, ExternalLink, Printer } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { FulfillmentPanel, OrderNoteForm } from "@/components/admin/orders/fulfillment-panel";
import { RetryNotificationButton } from "@/components/admin/notifications/retry-button";
import { RefundForm } from "@/components/admin/orders/refund-form";
import { AdminPageHeader } from "@/components/admin/page-header";
import { MediaImage } from "@/components/shared/media-image";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { buildOrderTimeline, EMAIL_LABEL, NOTIFICATION_LABEL } from "@/lib/admin/order-timeline";
import { requireAdmin, requireAdminPage } from "@/lib/auth/guards";
import { formatPrice } from "@/lib/format/currency";
import { formatDateTime } from "@/lib/format/date";
import {
  CANCELLABLE_FULFILLMENT,
  formatOrderNumber,
  OPEN_SHIPMENT_STATUSES,
  orderStage,
} from "@/lib/format/order-status";
import { paymentState, PROVIDER_LABEL } from "@/lib/format/payment-state";
import { getOrderForAdmin, type AdminOrderDetail } from "@/lib/services/admin-orders";
import { hasNotificationHandler } from "@/lib/services/notifications";

export const metadata: Metadata = { title: "Order" };

const MANAGERS = ["OWNER", "ADMIN"] as const;

async function load(id: string) {
  const context = await requireAdmin();
  if (!/^[a-z0-9]{1,64}$/i.test(id)) return null;
  const order = await getOrderForAdmin(id);
  return order ? { order, role: context.user.role } : null;
}

type Order = AdminOrderDetail;

function Section({
  title,
  children,
  actions,
}: {
  title: string;
  children: React.ReactNode;
  actions?: React.ReactNode;
}) {
  const id = `order-${title.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <section aria-labelledby={id} className="border border-border bg-card p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 id={id} className="text-sm font-semibold">
          {title}
        </h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-mono tabular-nums">{children}</dd>
    </div>
  );
}

function Reference({ label, value }: { label: string; value: string | null }) {
  if (!value) return null;
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="truncate font-mono text-xs" title={value}>
        {value}
      </dd>
    </div>
  );
}

function AddressBlock({ address }: { address: Order["addresses"][number] }) {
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
      {address.phone ? (
        <>
          <br />
          <a href={`tel:${address.phone}`} className="underline-offset-4 hover:underline">
            {address.phone}
          </a>
        </>
      ) : null}
    </address>
  );
}

/** What can still be refunded: the latest successful payment, less refunds made or pending. */
function refundableFor(order: Order) {
  const payment = [...order.payments]
    .filter((entry) => entry.status === "SUCCEEDED")
    .sort((a, b) => (b.succeededAt?.getTime() ?? 0) - (a.succeededAt?.getTime() ?? 0))[0];
  if (!payment) return null;
  const pending = order.refunds
    .filter((refund) => refund.paymentId === payment.id && refund.status === "PENDING")
    .reduce((sum, refund) => sum + refund.amount, 0);
  return { payment, amount: Math.max(0, payment.amount - payment.amountRefunded - pending) };
}

export default async function OrderDetailPage({ params }: PageProps<"/admin/orders/[id]">) {
  await requireAdminPage();
  const data = await load((await params).id);
  if (!data) notFound();
  const { order, role } = data;
  const reference = formatOrderNumber(order.orderNumber);
  const stage = orderStage(order);
  const refundable = refundableFor(order);
  const canManage = (MANAGERS as readonly string[]).includes(role);
  const shipping = order.addresses.find((address) => address.type === "SHIPPING");
  const billing = order.addresses.find((address) => address.type === "BILLING");
  const openShipment =
    order.shipments.find((shipment) =>
      (OPEN_SHIPMENT_STATUSES as readonly string[]).includes(shipment.status),
    ) ?? null;
  const canCancel =
    (order.status === "PENDING" || order.status === "CONFIRMED") &&
    (CANCELLABLE_FULFILLMENT as readonly string[]).includes(order.fulfillmentStatus);
  const money = (amount: number) => formatPrice(amount, order.currency);
  const timeline = buildOrderTimeline(order, {
    formatMoney: formatPrice,
    hasHandler: (type) => hasNotificationHandler(type),
  });
  const customerName =
    [order.customer?.firstName, order.customer?.lastName].filter(Boolean).join(" ") ||
    (shipping ? `${shipping.firstName} ${shipping.lastName}` : null);

  return (
    <div className="space-y-4">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href="/admin/orders">
          <ArrowLeft aria-hidden="true" data-icon="inline-start" /> Orders
        </Link>
      </Button>
      <AdminPageHeader
        title={reference}
        description={`Placed ${formatDateTime(order.placedAt)} by ${order.email}`}
        actions={
          <>
            <Button asChild variant="outline" size="sm">
              <a href={`/admin/print/orders/${order.id}`} target="_blank" rel="noopener">
                <Printer aria-hidden="true" data-icon="inline-start" /> Packing slip
              </a>
            </Button>
            <Button asChild variant="outline" size="sm">
              <a href={`/api/admin/orders/${order.id}/export`} download>
                <Download aria-hidden="true" data-icon="inline-start" /> Export
              </a>
            </Button>
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-1.5" aria-label="Order status">
        <StatusBadge kind="stage" status={stage} />
        <StatusBadge kind="payment" status={order.paymentStatus} />
        <StatusBadge kind="fulfillment" status={order.fulfillmentStatus} />
        {order.paymentProvider ? (
          <span className="text-xs text-muted-foreground">
            via {PROVIDER_LABEL[order.paymentProvider]}
          </span>
        ) : null}
      </div>

      {order.requiresAttention ? (
        <div
          role="alert"
          className="flex gap-3 border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm"
        >
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-destructive" />
          <div className="space-y-1">
            <p className="font-medium">Needs attention</p>
            <p className="whitespace-pre-line text-muted-foreground">
              {order.attentionReason ?? "Check this order's payments and stock."}
            </p>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-4">
          <Section title="Fulfilment">
            <FulfillmentPanel
              orderId={order.id}
              stage={stage}
              fulfillmentStatus={order.fulfillmentStatus}
              shipment={
                openShipment
                  ? {
                      id: openShipment.id,
                      status: openShipment.status,
                      carrierCode: openShipment.carrierCode,
                      carrier: openShipment.carrier,
                      trackingNumber: openShipment.trackingNumber,
                      trackingUrl: openShipment.trackingUrl,
                    }
                  : null
              }
              canCancel={canCancel}
              canManage={canManage}
              refundable={
                refundable && refundable.amount > 0
                  ? {
                      amount: refundable.amount,
                      currency: refundable.payment.currency,
                      providerLabel: PROVIDER_LABEL[refundable.payment.provider],
                    }
                  : null
              }
            />
          </Section>

          <Section title="Items">
            <ul className="divide-y divide-border">
              {order.items.map((item) => (
                <li key={item.id} className="flex items-start gap-3 py-3 text-sm">
                  <div className="relative size-16 shrink-0 overflow-hidden bg-muted">
                    {item.imageUrl ? (
                      <MediaImage
                        src={item.imageUrl}
                        alt={item.productName}
                        fill
                        sizes="64px"
                        className="object-cover"
                      />
                    ) : null}
                  </div>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="font-medium">{item.productName}</p>
                    <dl className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                      <div className="flex gap-1">
                        <dt>SKU</dt>
                        <dd className="font-mono text-foreground">{item.sku}</dd>
                      </div>
                      <div className="flex gap-1">
                        <dt>Size</dt>
                        <dd className="text-foreground">{item.size}</dd>
                      </div>
                      <div className="flex gap-1">
                        <dt>Colour</dt>
                        <dd className="text-foreground">{item.color}</dd>
                      </div>
                      <div className="flex gap-1">
                        <dt>Qty</dt>
                        <dd className="text-foreground">{item.quantity}</dd>
                      </div>
                    </dl>
                    <p className="text-xs text-muted-foreground">
                      {money(item.unitPrice)} each
                      {item.compareAtPrice && item.compareAtPrice > item.unitPrice ? (
                        <>
                          {" "}
                          (was <s>{money(item.compareAtPrice)}</s>)
                        </>
                      ) : null}
                      {item.discountTotal > 0
                        ? ` · code discount −${money(item.discountTotal)}`
                        : ""}
                    </p>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    {item.discountTotal > 0 ? (
                      <span className="block text-xs text-muted-foreground line-through">
                        {money(item.lineSubtotal)}
                      </span>
                    ) : null}
                    {money(item.lineTotal)}
                  </div>
                </li>
              ))}
            </ul>
            <dl className="mt-3 space-y-1 border-t border-border pt-3">
              <Row label="Subtotal">{money(order.subtotal)}</Row>
              {order.discountTotal > 0 ? (
                <Row label={order.discountCode ? `Discount (${order.discountCode})` : "Discount"}>
                  −{money(order.discountTotal)}
                </Row>
              ) : null}
              <Row label={order.shippingMethodName ?? "Shipping"}>{money(order.shippingTotal)}</Row>
              <Row label="Tax">{money(order.taxTotal)}</Row>
              <div className="flex justify-between gap-4 pt-1 text-sm font-semibold">
                <dt>Total</dt>
                <dd className="font-mono tabular-nums">{money(order.total)}</dd>
              </div>
              {order.amountRefunded > 0 ? (
                <Row label="Refunded">−{money(order.amountRefunded)}</Row>
              ) : null}
            </dl>
            <p className="mt-2 text-xs text-muted-foreground">
              Prices are as charged at checkout and can&apos;t be edited.
            </p>
          </Section>

          <Section title="Payments">
            {order.payments.length === 0 ? (
              <p className="text-sm text-muted-foreground">No payment attempts yet.</p>
            ) : (
              <ul className="space-y-3">
                {order.payments.map((payment) => {
                  const paypal = payment.provider === "PAYPAL";
                  return (
                    <li
                      key={payment.id}
                      data-payment-provider={payment.provider}
                      className="space-y-3 border border-border bg-background p-3"
                    >
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-medium">{PROVIDER_LABEL[payment.provider]}</span>
                        <StatusBadge
                          kind="attempt"
                          status={paymentState({
                            ...payment,
                            refunds: order.refunds.filter(
                              (refund) => refund.paymentId === payment.id,
                            ),
                          })}
                        />
                        <span className="ml-auto font-mono tabular-nums">
                          {formatPrice(payment.amount, payment.currency)}
                        </span>
                      </div>
                      <dl className="grid gap-2 sm:grid-cols-2">
                        <Reference
                          label={paypal ? "PayPal order ID" : "Stripe Checkout Session"}
                          value={payment.providerReference}
                        />
                        <Reference
                          label={paypal ? "PayPal capture ID" : "Stripe PaymentIntent"}
                          value={payment.providerPaymentId}
                        />
                        <Reference label="Method" value={payment.methodType} />
                        <Reference
                          label="Paid"
                          value={payment.succeededAt ? formatDateTime(payment.succeededAt) : null}
                        />
                      </dl>
                      {payment.failureReason ? (
                        <p className="text-xs text-destructive">{payment.failureReason}</p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>

          <Section title="Refunds">
            {order.refunds.length === 0 ? (
              <p className="text-sm text-muted-foreground">No refunds.</p>
            ) : (
              <ul className="divide-y divide-border">
                {order.refunds.map((refund) => (
                  <li
                    key={refund.id}
                    className="flex flex-wrap items-start gap-x-4 gap-y-1 py-2 text-sm"
                  >
                    <span className="font-mono tabular-nums">
                      {formatPrice(refund.amount, refund.currency)}
                    </span>
                    <span className="eyebrow text-muted-foreground">
                      {refund.status.toLowerCase()}
                    </span>
                    <span className="min-w-0 flex-1 text-muted-foreground">
                      {refund.reason ?? "No reason given"}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {formatDateTime(refund.createdAt)}
                      {refund.adminUser ? ` · ${refund.adminUser.name}` : ""}
                    </span>
                    {refund.providerRefundId ? (
                      <span className="w-full truncate font-mono text-xs text-muted-foreground">
                        {refund.providerRefundId}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {refundable && refundable.amount > 0 ? (
              canManage ? (
                <div className="mt-4 border-t border-border pt-4">
                  <RefundForm
                    orderId={order.id}
                    refundable={refundable.amount}
                    currency={refundable.payment.currency}
                    providerLabel={PROVIDER_LABEL[refundable.payment.provider]}
                  />
                </div>
              ) : (
                <p className="mt-3 text-xs text-muted-foreground">
                  Only owners and admins can issue refunds.
                </p>
              )
            ) : null}
          </Section>

          <Section title="Shipments">
            {order.shipments.length === 0 ? (
              <p className="text-sm text-muted-foreground">No shipments yet.</p>
            ) : (
              <ul className="space-y-3">
                {order.shipments.map((shipment) => (
                  <li
                    key={shipment.id}
                    data-shipment-status={shipment.status}
                    className="space-y-2 border border-border bg-background p-3 text-sm"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{shipment.carrier ?? "Carrier"}</span>
                      <StatusBadge kind="shipment" status={shipment.status} />
                    </div>
                    {shipment.trackingNumber ? (
                      <p className="font-mono text-xs">
                        {shipment.trackingUrl ? (
                          <a
                            href={shipment.trackingUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 underline-offset-4 hover:underline"
                          >
                            {shipment.trackingNumber}
                            <ExternalLink aria-hidden="true" className="size-3" />
                            <span className="sr-only">(opens carrier tracking)</span>
                          </a>
                        ) : (
                          shipment.trackingNumber
                        )}
                      </p>
                    ) : null}
                    <dl className="grid gap-1 text-xs text-muted-foreground sm:grid-cols-2">
                      <div>
                        <dt className="inline">Created </dt>
                        <dd className="inline">
                          {formatDateTime(shipment.createdAt)}
                          {shipment.createdBy ? ` by ${shipment.createdBy.name}` : ""}
                        </dd>
                      </div>
                      {shipment.shippedAt ? (
                        <div>
                          <dt className="inline">Shipped </dt>
                          <dd className="inline">{formatDateTime(shipment.shippedAt)}</dd>
                        </div>
                      ) : null}
                      {shipment.deliveredAt ? (
                        <div>
                          <dt className="inline">Delivered </dt>
                          <dd className="inline">{formatDateTime(shipment.deliveredAt)}</dd>
                        </div>
                      ) : null}
                      {shipment.cancelledAt ? (
                        <div>
                          <dt className="inline">Voided </dt>
                          <dd className="inline">{formatDateTime(shipment.cancelledAt)}</dd>
                        </div>
                      ) : null}
                    </dl>
                    {shipment.note ? <p className="text-xs">{shipment.note}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Notifications">
            {order.outboxEvents.length === 0 && order.emailEvents.length === 0 ? (
              <p className="text-sm text-muted-foreground">No notifications yet.</p>
            ) : (
              <div className="space-y-4">
                <ul className="divide-y divide-border" aria-label="Notification events">
                  {order.outboxEvents.map((event) => {
                    const label = NOTIFICATION_LABEL[event.type] ?? event.type;
                    const failing =
                      event.status === "FAILED" ||
                      (event.status === "PENDING" && event.attempts > 0);
                    return (
                      <li
                        key={event.id}
                        data-notification-type={event.type}
                        data-notification-status={event.status}
                        className="flex flex-col gap-2 py-2 text-sm sm:flex-row sm:items-center"
                      >
                        <div className="min-w-0 flex-1">
                          <p>
                            {label}{" "}
                            <span className="eyebrow text-muted-foreground">
                              {event.status === "PROCESSED"
                                ? "done"
                                : event.status === "PENDING" && event.attempts === 0
                                  ? event.availableAt > new Date()
                                    ? `scheduled ${formatDateTime(event.availableAt)}`
                                    : "queued"
                                  : event.status.toLowerCase()}
                            </span>
                          </p>
                          {event.lastError || event.result ? (
                            <p
                              className={`text-xs ${event.lastError ? "text-destructive" : "text-muted-foreground"}`}
                            >
                              {event.lastError ?? event.result}
                            </p>
                          ) : null}
                        </div>
                        {failing ? (
                          <RetryNotificationButton eventId={event.id} label={label} />
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
                {order.emailEvents.length ? (
                  <ul className="space-y-1 border-t border-border pt-3 text-xs" aria-label="Emails">
                    {order.emailEvents.map((email) => (
                      <li key={email.id} className="flex flex-wrap gap-x-2">
                        <span>{EMAIL_LABEL[email.template] ?? email.template}</span>
                        <span className="text-muted-foreground">to {email.toEmail}</span>
                        <span className="eyebrow">{email.status.toLowerCase()}</span>
                        {email.attempts > 1 ? (
                          <span className="text-muted-foreground">{email.attempts} attempts</span>
                        ) : null}
                        <span className="ml-auto text-muted-foreground">
                          {formatDateTime(email.sentAt ?? email.createdAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            )}
          </Section>

          <Section title="Timeline">
            <ol className="space-y-3" aria-label="Order timeline, newest first">
              {timeline.map((entry) => (
                <li
                  key={entry.id}
                  data-kind={entry.kind}
                  className="grid gap-x-3 text-sm sm:grid-cols-[9.5rem_minmax(0,1fr)]"
                >
                  <time dateTime={entry.at.toISOString()} className="text-xs text-muted-foreground">
                    {formatDateTime(entry.at)}
                  </time>
                  <div className="min-w-0">
                    <p>
                      {entry.title}
                      {entry.actor ? (
                        <span className="text-xs text-muted-foreground"> · {entry.actor}</span>
                      ) : null}
                    </p>
                    {entry.detail ? (
                      <p className="text-xs whitespace-pre-line text-muted-foreground">
                        {entry.detail}
                      </p>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>
          </Section>
        </div>

        <div className="space-y-4">
          <Section title="Customer">
            <div className="space-y-1 text-sm">
              {customerName ? <p className="font-medium">{customerName}</p> : null}
              <p className="break-all">
                <a href={`mailto:${order.email}`} className="underline-offset-4 hover:underline">
                  {order.email}
                </a>
              </p>
              {order.phone ? (
                <p>
                  <a href={`tel:${order.phone}`} className="underline-offset-4 hover:underline">
                    {order.phone}
                  </a>
                </p>
              ) : null}
              {order.customer ? (
                <p className="text-xs text-muted-foreground">
                  {order.customer.acceptsMarketing
                    ? "Subscribed to marketing"
                    : "Not subscribed to marketing"}
                </p>
              ) : null}
            </div>
          </Section>
          {shipping ? (
            <Section title="Shipping address">
              <AddressBlock address={shipping} />
              {order.shippingMethodName ? (
                <p className="mt-2 text-xs text-muted-foreground">{order.shippingMethodName}</p>
              ) : null}
            </Section>
          ) : null}
          <Section title="Billing address">
            {billing ? (
              <AddressBlock address={billing} />
            ) : (
              <p className="text-sm text-muted-foreground">Same as shipping</p>
            )}
          </Section>
          {order.customerNote ? (
            <Section title="Customer note">
              <p className="text-sm whitespace-pre-line">{order.customerNote}</p>
            </Section>
          ) : null}
          <Section title="Internal notes">
            <div className="space-y-4">
              <OrderNoteForm orderId={order.id} />
              {order.notes.length ? (
                <ul className="space-y-3 border-t border-border pt-3">
                  {order.notes.map((note) => (
                    <li key={note.id} className="space-y-0.5 text-sm">
                      <p className="whitespace-pre-line">{note.body}</p>
                      <p className="text-xs text-muted-foreground">
                        {note.adminUser?.name ?? "Staff"} · {formatDateTime(note.createdAt)}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </Section>
        </div>
      </div>
    </div>
  );
}
