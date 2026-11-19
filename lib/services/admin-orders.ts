import "server-only";

import { BRAND } from "@/lib/brand";
import { prisma } from "@/lib/db/prisma";
import type { DbClient } from "@/lib/db/types";
import {
  formatOrderNumber,
  ORDER_STAGE_META,
  orderStage,
  parseOrderNumber,
  type OrderStage,
} from "@/lib/format/order-status";
import type { Prisma } from "@/lib/generated/prisma/client";
import { toCsv } from "@/lib/inventory/csv";
import { toProviderDecimal } from "@/lib/payments/amounts";
import type { AdminOrderFilters } from "@/lib/validations/admin-orders";

/**
 * Admin order queries: the filtered list (and its CSV export), and one
 * order with everything the detail screen shows.
 */

function stageWhere(stage: OrderStage): Prisma.OrderWhereInput {
  const open = { status: { not: "CANCELLED" as const } };
  switch (stage) {
    case "PENDING_PAYMENT":
      return { status: "PENDING" };
    case "PAID":
      return { status: "CONFIRMED", fulfillmentStatus: "UNFULFILLED" };
    case "CANCELLED":
      return { status: "CANCELLED" };
    default:
      return { ...open, fulfillmentStatus: stage };
  }
}

function startOfDay(date: string) {
  return new Date(`${date}T00:00:00.000Z`);
}

export function orderListWhere(filters: AdminOrderFilters): Prisma.OrderWhereInput {
  const and: Prisma.OrderWhereInput[] = [];
  if (filters.stage) and.push(stageWhere(filters.stage));
  if (filters.payment) and.push({ paymentStatus: filters.payment });
  if (filters.fulfillment) and.push({ fulfillmentStatus: filters.fulfillment });
  if (filters.provider) and.push({ paymentProvider: filters.provider });
  if (filters.attention) and.push({ requiresAttention: true });
  if (filters.from) and.push({ placedAt: { gte: startOfDay(filters.from) } });
  if (filters.to) {
    const end = startOfDay(filters.to);
    end.setUTCDate(end.getUTCDate() + 1);
    and.push({ placedAt: { lt: end } });
  }
  const q = filters.q;
  if (q) {
    const orderNumber = parseOrderNumber(q);
    const contains = { contains: q, mode: "insensitive" as const };
    const words = q.split(/\s+/).filter(Boolean).slice(0, 3);
    and.push({
      OR: [
        ...(orderNumber ? [{ orderNumber }] : []),
        { email: contains },
        { phone: contains },
        { shipments: { some: { trackingNumber: contains } } },
        { payments: { some: { OR: [{ providerReference: q }, { providerPaymentId: q }] } } },
        // Customer name: every word must match the first or last name.
        {
          addresses: {
            some: {
              type: "SHIPPING",
              AND: words.map((word) => ({
                OR: [
                  { firstName: { contains: word, mode: "insensitive" as const } },
                  { lastName: { contains: word, mode: "insensitive" as const } },
                ],
              })),
            },
          },
        },
      ],
    });
  }
  return and.length ? { AND: and } : {};
}

function orderBy(filters: AdminOrderFilters): Prisma.OrderOrderByWithRelationInput[] {
  const field = { placed: "placedAt", total: "total", number: "orderNumber" } as const;
  return [{ [field[filters.sort]]: filters.dir }, { id: filters.dir }];
}

const listSelect = {
  id: true,
  orderNumber: true,
  placedAt: true,
  email: true,
  phone: true,
  status: true,
  paymentStatus: true,
  fulfillmentStatus: true,
  paymentProvider: true,
  requiresAttention: true,
  currency: true,
  subtotal: true,
  discountTotal: true,
  shippingTotal: true,
  taxTotal: true,
  total: true,
  amountRefunded: true,
  addresses: {
    where: { type: "SHIPPING" },
    select: { firstName: true, lastName: true, country: true },
  },
  shipments: {
    where: { status: { not: "CANCELLED" } },
    orderBy: { createdAt: "desc" },
    take: 1,
    select: { status: true, carrier: true, trackingNumber: true, trackingUrl: true },
  },
  payments: {
    where: { status: "SUCCEEDED" },
    orderBy: { succeededAt: "desc" },
    take: 1,
    select: { methodType: true },
  },
  items: { select: { quantity: true } },
} satisfies Prisma.OrderSelect;

type ListRow = Prisma.OrderGetPayload<{ select: typeof listSelect }>;

function toListItem(row: ListRow) {
  const address = row.addresses[0];
  const shipment = row.shipments[0] ?? null;
  return {
    id: row.id,
    orderNumber: row.orderNumber,
    placedAt: row.placedAt,
    email: row.email,
    customerName: address ? `${address.firstName} ${address.lastName}`.trim() : null,
    status: row.status,
    paymentStatus: row.paymentStatus,
    fulfillmentStatus: row.fulfillmentStatus,
    stage: orderStage(row),
    paymentProvider: row.paymentProvider,
    paymentMethod: row.payments[0]?.methodType ?? null,
    requiresAttention: row.requiresAttention,
    total: row.total,
    currency: row.currency,
    units: row.items.reduce((sum, item) => sum + item.quantity, 0),
    shipment,
  };
}

export type AdminOrderListItem = ReturnType<typeof toListItem>;

export async function listOrdersForAdmin(filters: AdminOrderFilters, db: DbClient = prisma) {
  const where = orderListWhere(filters);
  const [total, rows] = await Promise.all([
    db.order.count({ where }),
    db.order.findMany({
      where,
      orderBy: orderBy(filters),
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
      select: listSelect,
    }),
  ]);
  return {
    items: rows.map(toListItem),
    total,
    page: filters.page,
    pageSize: filters.pageSize,
    pageCount: Math.max(1, Math.ceil(total / filters.pageSize)),
  };
}

/** The most an export will include; narrow the filters for more. */
export const ORDER_EXPORT_LIMIT = 5000;

const money = (minor: number, currency: string) => toProviderDecimal(minor, currency);

/** The filtered order list as CSV (one row per order). */
export async function exportOrdersCsv(filters: AdminOrderFilters, db: DbClient = prisma) {
  const rows = await db.order.findMany({
    where: orderListWhere(filters),
    orderBy: orderBy(filters),
    take: ORDER_EXPORT_LIMIT,
    select: listSelect,
  });
  const header = [
    "order_number",
    "placed_at",
    "customer",
    "email",
    "phone",
    "stage",
    "order_status",
    "payment_status",
    "fulfillment_status",
    "payment_provider",
    "payment_method",
    "currency",
    "subtotal",
    "discount",
    "shipping",
    "tax",
    "total",
    "refunded",
    "units",
    "ship_to_country",
    "shipment_status",
    "carrier",
    "tracking_number",
    "tracking_url",
  ];
  const lines = rows.map((row) => {
    const item = toListItem(row);
    return [
      formatOrderNumber(row.orderNumber),
      row.placedAt.toISOString(),
      item.customerName,
      row.email,
      row.phone,
      ORDER_STAGE_META[item.stage].label,
      row.status,
      row.paymentStatus,
      row.fulfillmentStatus,
      row.paymentProvider,
      item.paymentMethod,
      row.currency,
      money(row.subtotal, row.currency),
      money(row.discountTotal, row.currency),
      money(row.shippingTotal, row.currency),
      money(row.taxTotal, row.currency),
      money(row.total, row.currency),
      money(row.amountRefunded, row.currency),
      item.units,
      row.addresses[0]?.country,
      item.shipment?.status,
      item.shipment?.carrier,
      item.shipment?.trackingNumber,
      item.shipment?.trackingUrl,
    ];
  });
  return { csv: toCsv([header, ...lines]), count: rows.length };
}

export async function getOrderForAdmin(id: string, db: DbClient = prisma) {
  return db.order.findUnique({
    where: { id },
    include: {
      customer: { select: { id: true, firstName: true, lastName: true, acceptsMarketing: true } },
      items: { orderBy: { createdAt: "asc" } },
      addresses: true,
      payments: { orderBy: { createdAt: "asc" } },
      shipments: {
        orderBy: { createdAt: "desc" },
        include: { createdBy: { select: { name: true } } },
      },
      refunds: {
        orderBy: { createdAt: "asc" },
        include: { adminUser: { select: { name: true } } },
      },
      redemptions: { include: { discount: { select: { code: true } } } },
      statusHistory: {
        orderBy: { createdAt: "desc" },
        include: { adminUser: { select: { name: true } } },
      },
      notes: {
        orderBy: { createdAt: "desc" },
        include: { adminUser: { select: { name: true } } },
      },
      emailEvents: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          template: true,
          toEmail: true,
          status: true,
          attempts: true,
          createdAt: true,
          sentAt: true,
          error: true,
        },
      },
      outboxEvents: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          type: true,
          status: true,
          attempts: true,
          lastError: true,
          result: true,
          availableAt: true,
          createdAt: true,
          processedAt: true,
        },
      },
    },
  });
}

export type AdminOrderDetail = NonNullable<Awaited<ReturnType<typeof getOrderForAdmin>>>;

/** One order with its lines, for "Export order details" (one row per line). */
export async function exportOrderCsv(id: string, db: DbClient = prisma) {
  const order = await getOrderForAdmin(id, db);
  if (!order) return null;
  const shipping = order.addresses.find((address) => address.type === "SHIPPING");
  const billing = order.addresses.find((address) => address.type === "BILLING");
  const shipment = order.shipments.find((entry) => entry.status !== "CANCELLED");
  const payment = [...order.payments].reverse().find((entry) => entry.status === "SUCCEEDED");
  const address = (value: typeof shipping) =>
    value
      ? [
          `${value.firstName} ${value.lastName}`,
          value.company,
          value.line1,
          value.line2,
          `${value.city}${value.region ? `, ${value.region}` : ""} ${value.postalCode}`,
          value.country,
        ]
          .filter(Boolean)
          .join(", ")
      : "";
  const header = [
    "order_number",
    "placed_at",
    "email",
    "phone",
    "order_status",
    "payment_status",
    "fulfillment_status",
    "payment_provider",
    "payment_reference",
    "capture_reference",
    "shipping_address",
    "billing_address",
    "carrier",
    "tracking_number",
    "sku",
    "product",
    "color",
    "size",
    "quantity",
    "currency",
    "unit_price",
    "compare_at_price",
    "line_subtotal",
    "line_discount",
    "line_total",
  ];
  const lines = order.items.map((item) => [
    formatOrderNumber(order.orderNumber),
    order.placedAt.toISOString(),
    order.email,
    order.phone,
    order.status,
    order.paymentStatus,
    order.fulfillmentStatus,
    payment?.provider ?? order.paymentProvider,
    payment?.providerReference,
    payment?.providerPaymentId,
    address(shipping),
    address(billing ?? shipping),
    shipment?.carrier,
    shipment?.trackingNumber,
    item.sku,
    item.productName,
    item.color,
    item.size,
    item.quantity,
    order.currency,
    money(item.unitPrice, order.currency),
    item.compareAtPrice === null ? "" : money(item.compareAtPrice, order.currency),
    money(item.lineSubtotal, order.currency),
    money(item.discountTotal, order.currency),
    money(item.lineTotal, order.currency),
  ]);
  const totals = (label: string, amount: number) => [
    formatOrderNumber(order.orderNumber),
    ...Array.from({ length: header.length - 3 }, () => ""),
    label,
    money(amount, order.currency),
  ];
  return {
    filename: `${BRAND.name.toLowerCase()}-order-${formatOrderNumber(order.orderNumber)}.csv`,
    csv: toCsv([
      header,
      ...lines,
      totals("subtotal", order.subtotal),
      totals("discount", order.discountTotal),
      totals("shipping", order.shippingTotal),
      totals("tax", order.taxTotal),
      totals("total", order.total),
      totals("refunded", order.amountRefunded),
    ]),
  };
}
