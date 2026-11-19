import { afterAll, beforeEach } from "vitest";

import { prisma } from "@/lib/db/prisma";

if (!new URL(process.env.DATABASE_URL ?? "").pathname.endsWith("_test")) {
  throw new Error("Integration tests must run against a *_test database.");
}

/** Every test starts from an empty (but migrated) database. */
beforeEach(async () => {
  const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  const list = tables.map(({ tablename }) => `"public"."${tablename}"`).join(", ");
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
});

afterAll(async () => {
  await prisma.$disconnect();
});
