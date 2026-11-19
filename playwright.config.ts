import { defineConfig, devices } from "@playwright/test";

import {
  E2E_ADMIN,
  E2E_CLOUDINARY,
  E2E_PAYPAL,
  E2E_RESEND,
  E2E_STRIPE,
  MOCK_PAYPAL_PORT,
  MOCK_PAYPAL_URL,
  MOCK_RESEND_PORT,
  MOCK_RESEND_URL,
  MOCK_STRIPE_PORT,
  MOCK_STRIPE_URL,
} from "./tests/e2e/admin-credentials";

const PORT = Number(process.env.PLAYWRIGHT_PORT ?? 3100);
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? `http://localhost:${PORT}`;
const MOCK_CLOUDINARY_PORT = 3199;

/**
 * E2E tests run against a production build (`next build && next start`) so
 * they exercise the same output that ships. Set PLAYWRIGHT_BASE_URL to test
 * an already-running server instead.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  // Releases stale e2e checkouts and restocks the variant shopper specs buy.
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : [["list"]],
  // A cold production server under parallel workers can take a few seconds to navigate.
  expect: { timeout: 10_000 },
  use: {
    baseURL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : [
        {
          // Stand-in for Cloudinary's APIs (verifies signatures like the real service).
          command: "node tests/e2e/mock-cloudinary.mjs",
          env: {
            MOCK_CLOUDINARY_PORT: String(MOCK_CLOUDINARY_PORT),
            MOCK_CLOUDINARY_KEY: E2E_CLOUDINARY.apiKey,
            MOCK_CLOUDINARY_SECRET: E2E_CLOUDINARY.apiSecret,
          },
          url: `http://localhost:${MOCK_CLOUDINARY_PORT}/health`,
          reuseExistingServer: !process.env.CI,
          timeout: 30_000,
        },
        {
          // Stand-in for the slice of Stripe's API the server calls.
          command: "node tests/e2e/mock-stripe.mjs",
          env: {
            MOCK_STRIPE_PORT: String(MOCK_STRIPE_PORT),
            MOCK_STRIPE_SECRET_KEY: E2E_STRIPE.secretKey,
          },
          url: `${MOCK_STRIPE_URL}/health`,
          reuseExistingServer: !process.env.CI,
          timeout: 30_000,
        },
        {
          // Stand-in for PayPal's Orders v2, refunds, and webhook verification.
          command: "node tests/e2e/mock-paypal.mjs",
          env: {
            MOCK_PAYPAL_PORT: String(MOCK_PAYPAL_PORT),
            MOCK_PAYPAL_CLIENT_ID: E2E_PAYPAL.clientId,
            MOCK_PAYPAL_CLIENT_SECRET: E2E_PAYPAL.clientSecret,
            MOCK_PAYPAL_WEBHOOK_ID: E2E_PAYPAL.webhookId,
          },
          url: `${MOCK_PAYPAL_URL}/health`,
          reuseExistingServer: !process.env.CI,
          timeout: 30_000,
        },
        {
          // Stand-in for Resend (send email, list domains) so emails can be asserted.
          command: "node tests/e2e/mock-resend.mjs",
          env: {
            MOCK_RESEND_PORT: String(MOCK_RESEND_PORT),
            MOCK_RESEND_API_KEY: E2E_RESEND.apiKey,
            MOCK_RESEND_DOMAIN: E2E_RESEND.domain,
          },
          url: `${MOCK_RESEND_URL}/health`,
          reuseExistingServer: !process.env.CI,
          timeout: 30_000,
        },
        {
          command: `pnpm build && pnpm start --port ${PORT}`,
          // Expose the design-system page in the production build under test.
          // CRON_SECRET lets the suite exercise the protected expiry job; the
          // admin and Cloudinary values are test-only (tests/e2e/admin-credentials.ts).
          env: {
            ENABLE_DESIGN_SHOWCASE: "1",
            CRON_SECRET: "e2e-cron-secret-0123456789",
            ADMIN_EMAIL: E2E_ADMIN.email,
            // Escaped: when a local .env also defines this key, Next's loader runs
            // $-expansion over the value; normalizePasswordHash strips the escapes.
            ADMIN_PASSWORD_HASH: E2E_ADMIN.passwordHash.replaceAll("$", "\\$"),
            AUTH_SECRET: E2E_ADMIN.authSecret,
            NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: E2E_CLOUDINARY.cloudName,
            CLOUDINARY_CLOUD_NAME: E2E_CLOUDINARY.cloudName,
            CLOUDINARY_API_KEY: E2E_CLOUDINARY.apiKey,
            CLOUDINARY_API_SECRET: E2E_CLOUDINARY.apiSecret,
            CLOUDINARY_API_BASE_URL: `http://localhost:${MOCK_CLOUDINARY_PORT}`,
            STRIPE_SECRET_KEY: E2E_STRIPE.secretKey,
            STRIPE_PUBLISHABLE_KEY: E2E_STRIPE.publishableKey,
            STRIPE_WEBHOOK_SECRET: E2E_STRIPE.webhookSecret,
            STRIPE_API_BASE_URL: MOCK_STRIPE_URL,
            PAYPAL_CLIENT_ID: E2E_PAYPAL.clientId,
            PAYPAL_CLIENT_SECRET: E2E_PAYPAL.clientSecret,
            PAYPAL_WEBHOOK_ID: E2E_PAYPAL.webhookId,
            PAYPAL_ENVIRONMENT: "sandbox",
            PAYPAL_API_BASE_URL: MOCK_PAYPAL_URL,
            RESEND_API_KEY: E2E_RESEND.apiKey,
            EMAIL_FROM: E2E_RESEND.from,
            ADMIN_NOTIFICATION_EMAIL: E2E_RESEND.adminInbox,
            // Read by the Resend SDK itself.
            RESEND_BASE_URL: MOCK_RESEND_URL,
          },
          url: baseURL,
          reuseExistingServer: !process.env.CI,
          // Generous: a cold production build can take several minutes on a busy machine.
          timeout: 480_000,
        },
      ],
});
