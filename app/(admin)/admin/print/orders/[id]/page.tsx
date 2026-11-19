import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PrintButton } from "@/components/admin/orders/print-button";
import { BrandLogo } from "@/components/shared/logo";
import { requireAdmin, requireAdminPage } from "@/lib/auth/guards";
import { formatLongDate } from "@/lib/format/date";
import { formatOrderNumber } from "@/lib/format/order-status";
import { getOrderForAdmin } from "@/lib/services/admin-orders";
import { getSetting } from "@/lib/services/settings";

export const metadata: Metadata = { title: "Packing slip" };

async function load(id: string) {
  await requireAdmin();
  if (!/^[a-z0-9]{1,64}$/i.test(id)) return null;
  const [order, store] = await Promise.all([getOrderForAdmin(id), getSetting("store")]);
  return order ? { order, store } : null;
}

/**
 * Printable packing slip: what goes in the box and where it goes. Prices
 * are left off on purpose (gifts, and it travels with the parcel).
 */
export default function PackingSlipPage({ params }: PageProps<"/admin/print/orders/[id]">) {
  return (
    <Suspense
      fallback={
        <p role="status" className="p-6 text-sm text-muted-foreground">
          Loading packing slip…
        </p>
      }
    >
      <PackingSlip params={params} />
    </Suspense>
  );
}

async function PackingSlip({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPage();
  const data = await load((await params).id);
  if (!data) notFound();
  const { order, store } = data;
  const shipping = order.addresses.find((address) => address.type === "SHIPPING");
  const shipment = order.shipments.find((entry) => entry.status !== "CANCELLED");
  const units = order.items.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <main className="mx-auto max-w-3xl bg-background p-6 text-foreground print:max-w-none print:p-0">
      <div className="mb-6 flex items-center justify-between gap-4 print:hidden">
        <p className="text-sm text-muted-foreground">Packing slip preview</p>
        <PrintButton />
      </div>
      <article className="space-y-8 border border-border p-8 print:border-0 print:p-0">
        <header className="flex items-start justify-between gap-6">
          <div className="space-y-1">
            <BrandLogo className="h-8" title={store.name} />
            <p className="text-sm">{store.name}</p>
            {store.supportEmail ? (
              <p className="text-xs text-muted-foreground">{store.supportEmail}</p>
            ) : null}
          </div>
          <div className="text-right">
            <h1 className="text-2xl font-semibold tracking-tight">Packing slip</h1>
            <p className="font-mono text-sm">{formatOrderNumber(order.orderNumber)}</p>
            <p className="text-xs text-muted-foreground">
              Ordered {formatLongDate(order.placedAt)}
            </p>
          </div>
        </header>

        <section className="grid gap-6 sm:grid-cols-2 print:grid-cols-2">
          <div>
            <h2 className="eyebrow mb-2 text-muted-foreground">Ship to</h2>
            {shipping ? (
              <address className="text-sm leading-relaxed not-italic">
                {shipping.firstName} {shipping.lastName}
                <br />
                {shipping.company ? (
                  <>
                    {shipping.company}
                    <br />
                  </>
                ) : null}
                {shipping.line1}
                {shipping.line2 ? (
                  <>
                    <br />
                    {shipping.line2}
                  </>
                ) : null}
                <br />
                {shipping.city}
                {shipping.region ? `, ${shipping.region}` : ""} {shipping.postalCode}
                <br />
                {shipping.country}
              </address>
            ) : (
              <p className="text-sm">No shipping address</p>
            )}
          </div>
          <div className="space-y-1 text-sm">
            <h2 className="eyebrow mb-2 text-muted-foreground">Shipment</h2>
            <p>{order.shippingMethodName ?? "Standard shipping"}</p>
            {shipment?.trackingNumber ? (
              <p>
                {shipment.carrier} · <span className="font-mono">{shipment.trackingNumber}</span>
              </p>
            ) : (
              <p className="text-muted-foreground">Tracking not assigned yet</p>
            )}
            <p className="text-muted-foreground">
              {units} item{units === 1 ? "" : "s"}
            </p>
          </div>
        </section>

        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">Items to pack</caption>
          <thead>
            <tr className="border-b border-foreground text-left">
              <th scope="col" className="w-10 py-2 font-medium">
                <span className="sr-only">Packed</span>
              </th>
              <th scope="col" className="py-2 font-medium">
                Item
              </th>
              <th scope="col" className="py-2 font-medium">
                SKU
              </th>
              <th scope="col" className="py-2 text-right font-medium">
                Qty
              </th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((item) => (
              <tr key={item.id} className="border-b border-border align-top">
                <td className="py-3">
                  <span
                    aria-hidden="true"
                    className="inline-block size-4 border border-foreground"
                  />
                </td>
                <td className="py-3">
                  <span className="block font-medium">{item.productName}</span>
                  <span className="block text-xs text-muted-foreground">
                    {item.color} · {item.size}
                  </span>
                </td>
                <td className="py-3 font-mono text-xs">{item.sku}</td>
                <td className="py-3 text-right font-mono tabular-nums">{item.quantity}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {order.customerNote ? (
          <section>
            <h2 className="eyebrow mb-2 text-muted-foreground">Note from the customer</h2>
            <p className="text-sm whitespace-pre-line">{order.customerNote}</p>
          </section>
        ) : null}

        <footer className="border-t border-border pt-4 text-xs text-muted-foreground">
          Thank you for shopping with {store.name}.
          {store.supportEmail ? ` Questions or returns: ${store.supportEmail}.` : ""}
        </footer>
      </article>
    </main>
  );
}
