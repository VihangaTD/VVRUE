import type { Prisma, PrismaClient } from "@/lib/generated/prisma/client";

/** Client handed to callbacks of `prisma.$transaction(async (tx) => …)`. */
export type TransactionClient = Prisma.TransactionClient;

/** Either the root client or a transaction client; lets services compose inside transactions. */
export type DbClient = PrismaClient | TransactionClient;
