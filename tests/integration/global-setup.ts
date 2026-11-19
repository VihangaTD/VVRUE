import { execSync } from "node:child_process";

import pg from "pg";

import { resolveTestDatabaseUrl } from "./database-url.mts";

/** Creates the test database if needed and applies all migrations to it. */
export default async function globalSetup() {
  const testUrl = new URL(resolveTestDatabaseUrl());
  const databaseName = testUrl.pathname.slice(1);

  const adminUrl = new URL(testUrl);
  adminUrl.pathname = "/postgres";
  adminUrl.search = "";
  const client = new pg.Client({ connectionString: adminUrl.toString() });
  await client.connect();
  try {
    const { rowCount } = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [
      databaseName,
    ]);
    if (!rowCount) await client.query(`CREATE DATABASE "${databaseName.replace(/"/g, "")}"`);
  } finally {
    await client.end();
  }

  execSync("pnpm exec prisma migrate deploy", {
    env: { ...process.env, DATABASE_URL: testUrl.toString() },
    stdio: "pipe",
  });
}
