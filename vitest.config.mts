import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

import { resolveTestDatabaseUrl } from "./tests/integration/database-url.mts";

const serverOnlyStub = fileURLToPath(new URL("./tests/stubs/server-only.ts", import.meta.url));

/** Unit-only runs (e.g. CI without Postgres) must not require a database URL. */
function integrationDatabaseUrl() {
  try {
    return resolveTestDatabaseUrl();
  } catch {
    return "postgresql://unconfigured@localhost:5432/unconfigured_test";
  }
}

export default defineConfig({
  plugins: [react()],
  resolve: {
    tsconfigPaths: true,
    alias: {
      // `server-only` throws outside a React Server environment; tests import server modules directly.
      "server-only": serverOnlyStub,
    },
  },
  test: {
    globals: false,
    coverage: {
      provider: "v8",
      include: ["lib/**/*.ts", "components/**/*.tsx"],
      exclude: ["lib/generated/**", "components/ui/**"],
    },
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          environment: "jsdom",
          setupFiles: ["./tests/setup.ts"],
          include: ["tests/unit/**/*.test.{ts,tsx}"],
          env: {
            SKIP_ENV_VALIDATION: "1",
            DATABASE_URL: "postgresql://unit:unit@localhost:5432/unit_test",
          },
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          environment: "node",
          include: ["tests/integration/**/*.test.ts"],
          globalSetup: ["./tests/integration/global-setup.ts"],
          setupFiles: ["./tests/integration/setup.ts"],
          // One shared database: run files serially.
          fileParallelism: false,
          testTimeout: 30_000,
          hookTimeout: 60_000,
          env: {
            NODE_ENV: "test",
            DATABASE_URL: integrationDatabaseUrl(),
          },
        },
      },
    ],
  },
});
