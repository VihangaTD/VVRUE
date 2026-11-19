/**
 * Test-only admin credentials for the Playwright server. Never use these
 * outside automated tests.
 */
export const E2E_ADMIN = {
  email: "e2e-admin@vv.test",
  password: "e2e-admin-passphrase-2026",
  passwordHash:
    "$argon2id$v=19$m=65536,t=3,p=4$iFRs9DbRmyW97T3SzYT6mQ$D9tXhAFMuUApjewcv44Gk3aMVwm/JNxFIYVXqDXCuCc",
  authSecret: "e2e-auth-secret-for-session-seals-0123456789",
} as const;

/** Test-only Cloudinary credentials for the mock server (tests/e2e/mock-cloudinary.mjs). */
export const E2E_CLOUDINARY = {
  cloudName: "vv-e2e",
  apiKey: "e2e-cloudinary-key",
  apiSecret: "e2e-cloudinary-secret-0123456789",
} as const;

/** Test-only Stripe keys for the mock API (tests/e2e/mock-stripe.mjs). Not real keys. */
export const E2E_STRIPE = {
  secretKey: "sk_test_e2e_vv_0123456789",
  publishableKey: "pk_test_e2e_vv_0123456789",
  webhookSecret: "whsec_e2e_vv_0123456789abcdef",
} as const;

export const MOCK_STRIPE_PORT = 3198;
export const MOCK_STRIPE_URL = `http://localhost:${MOCK_STRIPE_PORT}`;

/** Test-only PayPal credentials for the mock API (tests/e2e/mock-paypal.mjs). Not real keys. */
export const E2E_PAYPAL = {
  clientId: "e2e-paypal-client-0123456789",
  clientSecret: "e2e-paypal-secret-0123456789",
  webhookId: "e2e-paypal-webhook-0123456789",
  /** The only transmission signature the mock's verify-webhook-signature accepts. */
  validSignature: "e2e-valid-signature",
} as const;

export const MOCK_PAYPAL_PORT = 3197;
export const MOCK_PAYPAL_URL = `http://localhost:${MOCK_PAYPAL_PORT}`;

/** Test-only Resend settings for the mock API (tests/e2e/mock-resend.mjs). Not a real key. */
export const E2E_RESEND = {
  apiKey: "re_e2e_vv_0123456789abcdef",
  domain: "vv-e2e.test",
  from: "VVRUE <orders@vv-e2e.test>",
  adminInbox: "owner@vv-e2e.test",
} as const;

export const MOCK_RESEND_PORT = 3196;
export const MOCK_RESEND_URL = `http://localhost:${MOCK_RESEND_PORT}`;
