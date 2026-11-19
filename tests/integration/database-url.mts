import { config } from "dotenv";

/**
 * Resolves the integration-test database URL. Uses TEST_DATABASE_URL when
 * set, otherwise derives "<dev db>_test" from DATABASE_URL. Refuses anything
 * whose database name doesn't end in "_test", because the test setup
 * truncates every table between tests.
 */
export function resolveTestDatabaseUrl(): string {
  config({ quiet: true });
  const explicit = process.env.TEST_DATABASE_URL;
  const base = process.env.DATABASE_URL;
  if (!explicit && !base) {
    throw new Error("Set TEST_DATABASE_URL or DATABASE_URL to run integration tests.");
  }

  const url = new URL(explicit ?? base ?? "");
  if (!explicit) url.pathname = `${url.pathname.replace(/\/$/, "")}_test`;

  const databaseName = url.pathname.slice(1);
  if (!databaseName.endsWith("_test")) {
    throw new Error(
      `Refusing to run integration tests against "${databaseName}": the database name must end with "_test".`,
    );
  }
  return url.toString();
}
