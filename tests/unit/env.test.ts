// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import { requireServerEnv } from "@/lib/env";

describe("requireServerEnv", () => {
  it("throws a descriptive error for a missing integration key", () => {
    expect(() => requireServerEnv("STRIPE_SECRET_KEY")).toThrow(
      /Missing required environment variable "STRIPE_SECRET_KEY"/,
    );
  });
});

describe("production deployments", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  // Unit tests normally skip validation; these turn it back on.
  it("refuse to load an unsafe configuration", async () => {
    vi.stubEnv("SKIP_ENV_VALIDATION", "");
    vi.stubEnv("DATABASE_URL", "postgresql://vv:pw@localhost:5434/vv_store");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3000");
    vi.resetModules();
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(import("@/lib/env")).rejects.toThrow(/Invalid environment variables/);
    expect(JSON.stringify(errors.mock.calls)).toContain("NEXT_PUBLIC_SITE_URL must use https://");
    errors.mockRestore();
  });

  it("leave previews and local builds alone", async () => {
    vi.stubEnv("SKIP_ENV_VALIDATION", "");
    vi.stubEnv("DATABASE_URL", "postgresql://vv:pw@localhost:5434/vv_store");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.resetModules();
    await expect(import("@/lib/env")).resolves.toHaveProperty("env");
  });
});
