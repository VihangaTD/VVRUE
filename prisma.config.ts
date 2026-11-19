import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    // react-server condition lets the seed reuse `server-only` service modules.
    seed: "tsx --conditions=react-server prisma/seed.ts",
  },
  datasource: {
    // Read lazily so `prisma generate` works in CI without a database.
    // Migrations take advisory locks, so they need a direct (unpooled)
    // connection; the app itself uses the pooled DATABASE_URL.
    url: process.env.DIRECT_URL || process.env.DATABASE_URL,
  },
});
