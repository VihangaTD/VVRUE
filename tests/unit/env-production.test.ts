// @vitest-environment node
import { describe, expect, it } from "vitest";

import { checkProductionEnv, isProductionDeployment } from "@/lib/env-production";

const LIVE = {
  DATABASE_URL: "postgresql://vv:secret@ep-cool-1-pooler.neon.tech/vv?sslmode=require",
  DIRECT_URL: "postgresql://vv:secret@ep-cool-1.neon.tech/vv?sslmode=require",
  NEXT_PUBLIC_SITE_URL: "https://vv.example",
  AUTH_SECRET: "x".repeat(40),
  ADMIN_EMAIL: "owner@vv.example",
  ADMIN_PASSWORD_HASH: "$argon2id$v=19$m=65536,t=3,p=4$abc$def",
  CRON_SECRET: "c".repeat(32),
  STRIPE_SECRET_KEY: "sk_live_abc",
  STRIPE_PUBLISHABLE_KEY: "pk_live_abc",
  STRIPE_WEBHOOK_SECRET: "whsec_abc",
  PAYPAL_CLIENT_ID: "id",
  PAYPAL_CLIENT_SECRET: "secret",
  PAYPAL_ENVIRONMENT: "live",
  PAYPAL_WEBHOOK_ID: "WH-1",
  RESEND_API_KEY: "re_abc",
  RESEND_WEBHOOK_SECRET: "whsec_resend",
  EMAIL_FROM: "VVRUE <orders@vv.example>",
  ADMIN_NOTIFICATION_EMAIL: "owner@vv.example",
  REVIEW_TOKEN_SECRET: "r".repeat(40),
  CLOUDINARY_API_KEY: "key",
  CLOUDINARY_API_SECRET: "secret",
  NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: "vv",
  MONITORING_WEBHOOK_URL: "https://alerts.example/hook",
};

describe("production environment rules", () => {
  it("accepts a complete live configuration", () => {
    expect(checkProductionEnv(LIVE)).toEqual({ errors: [], warnings: [] });
  });

  it("refuses localhost, http, and missing secrets", () => {
    const { errors } = checkProductionEnv({
      ...LIVE,
      NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
      DATABASE_URL: "postgresql://vv:pw@localhost:5434/vv_store",
      AUTH_SECRET: "",
      CRON_SECRET: undefined,
    });
    expect(errors).toEqual(
      expect.arrayContaining([
        "AUTH_SECRET is required in production.",
        "CRON_SECRET is required in production.",
        "NEXT_PUBLIC_SITE_URL must use https://.",
        "NEXT_PUBLIC_SITE_URL must be the public domain, not a local address.",
        "DATABASE_URL points at a local database.",
      ]),
    );
  });

  it("refuses mock API hosts and the email test recipient", () => {
    const { errors } = checkProductionEnv({
      ...LIVE,
      STRIPE_API_BASE_URL: "http://127.0.0.1:3198",
      PAYPAL_API_BASE_URL: "http://127.0.0.1:3197",
      CLOUDINARY_API_BASE_URL: "http://127.0.0.1:3199",
      RESEND_BASE_URL: "http://127.0.0.1:3196",
      EMAIL_TEST_RECIPIENT: "me@example.com",
    });
    expect(errors).toHaveLength(5);
    expect(errors.join(" ")).toMatch(/EMAIL_TEST_RECIPIENT must not be set/);
  });

  it("never accepts test payments silently, and never switches modes", () => {
    const test = {
      ...LIVE,
      STRIPE_SECRET_KEY: "sk_test_abc",
      STRIPE_PUBLISHABLE_KEY: "pk_test_abc",
      PAYPAL_ENVIRONMENT: "sandbox",
    };
    const refused = checkProductionEnv(test);
    expect(refused.errors).toHaveLength(2);
    expect(refused.errors[0]).toMatch(/Stripe uses test keys.*ALLOW_TEST_PAYMENTS=1/);

    // An explicit opt-in turns them into warnings; the values themselves are untouched.
    const allowed = checkProductionEnv({ ...test, ALLOW_TEST_PAYMENTS: "1" });
    expect(allowed.errors).toEqual([]);
    expect(allowed.warnings.join(" ")).toMatch(/PayPal is in sandbox/);
    expect(test.PAYPAL_ENVIRONMENT).toBe("sandbox");
  });

  it("catches Stripe keys from different modes", () => {
    const { errors } = checkProductionEnv({ ...LIVE, STRIPE_PUBLISHABLE_KEY: "pk_test_abc" });
    expect(errors.join(" ")).toMatch(/different modes/);
  });

  it("warns about optional safety nets and temporary domains", () => {
    const { errors, warnings } = checkProductionEnv({
      ...LIVE,
      NEXT_PUBLIC_SITE_URL: "https://vv-store.vercel.app",
      MONITORING_WEBHOOK_URL: undefined,
      DIRECT_URL: undefined,
    });
    expect(errors).toEqual([]);
    expect(warnings).toHaveLength(3);
  });

  it("applies only to Vercel production deployments (or when forced)", () => {
    expect(isProductionDeployment({ VERCEL_ENV: "production" })).toBe(true);
    expect(isProductionDeployment({ VERCEL_ENV: "preview" })).toBe(false);
    expect(isProductionDeployment({ NODE_ENV: "production" })).toBe(false);
    expect(isProductionDeployment({ ENFORCE_PRODUCTION_ENV: "1" })).toBe(true);
  });
});
