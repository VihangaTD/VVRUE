import "server-only";

import { prisma } from "@/lib/db/prisma";
import type { DbClient } from "@/lib/db/types";
import type { Prisma } from "@/lib/generated/prisma/client";

type CustomerInput = {
  email: string;
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  acceptsMarketing?: boolean;
};

/**
 * Finds or creates the customer for a checkout email. Existing names/phones
 * are only filled in, never overwritten; marketing consent only ever opts in
 * here (opting out is an explicit action elsewhere).
 */
export async function upsertCustomerByEmail(input: CustomerInput, db: DbClient = prisma) {
  const email = input.email.trim().toLowerCase();
  const existing = await db.customer.findUnique({ where: { email } });
  if (!existing) {
    return db.customer.create({
      data: {
        email,
        firstName: input.firstName ?? null,
        lastName: input.lastName ?? null,
        phone: input.phone ?? null,
        acceptsMarketing: input.acceptsMarketing ?? false,
      },
    });
  }
  return db.customer.update({
    where: { id: existing.id },
    data: {
      firstName: existing.firstName ?? input.firstName ?? null,
      lastName: existing.lastName ?? input.lastName ?? null,
      phone: existing.phone ?? input.phone ?? null,
      acceptsMarketing: existing.acceptsMarketing || (input.acceptsMarketing ?? false),
    },
  });
}

export async function listCustomers(
  { search, page = 1, pageSize = 25 }: { search?: string; page?: number; pageSize?: number } = {},
  db: DbClient = prisma,
) {
  const where: Prisma.CustomerWhereInput = search
    ? {
        OR: [
          { email: { contains: search, mode: "insensitive" } },
          { firstName: { contains: search, mode: "insensitive" } },
          { lastName: { contains: search, mode: "insensitive" } },
        ],
      }
    : {};
  const [total, customers] = await Promise.all([
    db.customer.count({ where }),
    db.customer.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { _count: { select: { orders: true } } },
    }),
  ]);

  // Lifetime spend from paid orders only, net of refunds.
  const spend = await db.order.groupBy({
    by: ["customerId"],
    where: {
      customerId: { in: customers.map((customer) => customer.id) },
      paymentStatus: { in: ["PAID", "PARTIALLY_REFUNDED", "REFUNDED"] },
    },
    _sum: { total: true, amountRefunded: true },
  });
  const spendById = new Map(
    spend.map((row) => [row.customerId, (row._sum.total ?? 0) - (row._sum.amountRefunded ?? 0)]),
  );

  return {
    items: customers.map((customer) => ({
      ...customer,
      lifetimeSpend: spendById.get(customer.id) ?? 0,
    })),
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  };
}
