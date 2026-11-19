/**
 * Production configuration rules, shared by env validation (which fails the
 * build and boot of a Vercel production deployment on any error) and
 * `pnpm check:production-env` (which also prints the warnings).
 *
 * Nothing here switches a payment provider to live mode: test or sandbox
 * credentials in production are refused unless ALLOW_TEST_PAYMENTS=1 says so
 * on purpose (a soft launch on the real domain), and moving to live keys is
 * always a manual change in the hosting dashboard.
 */

type Values = Record<string, string | undefined>;

export type ProductionEnvReport = { errors: string[]; warnings: string[] };

/** Variables production can't run without. */
const REQUIRED = [
  "DATABASE_URL",
  "NEXT_PUBLIC_SITE_URL",
  "AUTH_SECRET",
  "ADMIN_EMAIL",
  "ADMIN_PASSWORD_HASH",
  "CRON_SECRET",
  "STRIPE_SECRET_KEY",
  "STRIPE_PUBLISHABLE_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "PAYPAL_CLIENT_ID",
  "PAYPAL_CLIENT_SECRET",
  "PAYPAL_WEBHOOK_ID",
  "RESEND_API_KEY",
  "EMAIL_FROM",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
  "NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME",
] as const;

/** Test-only switches that must never reach production. */
const FORBIDDEN = {
  STRIPE_API_BASE_URL: "points Stripe traffic at a mock server",
  PAYPAL_API_BASE_URL: "points PayPal traffic at a mock server",
  CLOUDINARY_API_BASE_URL: "points Cloudinary traffic at a mock server",
  RESEND_BASE_URL: "points email traffic at a mock server",
  EMAIL_TEST_RECIPIENT: "redirects every customer email to one test inbox",
  SKIP_ENV_VALIDATION: "turns off these checks",
} as const;

const RECOMMENDED = {
  DIRECT_URL: "migrations need the direct (unpooled) database URL when DATABASE_URL is pooled",
  RESEND_WEBHOOK_SECRET: "bounces and complaints won't be recorded",
  REVIEW_TOKEN_SECRET: "review links fall back to AUTH_SECRET; rotating it then voids them",
  ADMIN_NOTIFICATION_EMAIL: "new-order and contact emails fall back to Settings → Store",
  MONITORING_WEBHOOK_URL: "errors are only in the Vercel logs, with no alerts",
} as const;

const present = (values: Values, key: string) => (values[key] ?? "").trim() !== "";

function isLocalHost(hostname: string) {
  return (
    hostname === "localhost" ||
    hostname === "0.0.0.0" ||
    hostname === "[::1]" ||
    hostname.startsWith("127.") ||
    hostname.endsWith(".local")
  );
}

export function checkProductionEnv(values: Values): ProductionEnvReport {
  const errors: string[] = [];
  const warnings: string[] = [];

  for (const key of REQUIRED) {
    if (!present(values, key)) errors.push(`${key} is required in production.`);
  }
  for (const [key, why] of Object.entries(FORBIDDEN)) {
    if (present(values, key)) errors.push(`${key} must not be set in production (it ${why}).`);
  }

  const siteUrl = values.NEXT_PUBLIC_SITE_URL?.trim();
  if (siteUrl) {
    try {
      const url = new URL(siteUrl);
      if (url.protocol !== "https:") errors.push("NEXT_PUBLIC_SITE_URL must use https://.");
      if (isLocalHost(url.hostname)) {
        errors.push("NEXT_PUBLIC_SITE_URL must be the public domain, not a local address.");
      }
      if (url.pathname !== "/" || url.search || url.hash) {
        errors.push("NEXT_PUBLIC_SITE_URL must be the bare origin (https://example.com).");
      }
      if (url.hostname.endsWith(".vercel.app")) {
        warnings.push(
          "NEXT_PUBLIC_SITE_URL is a *.vercel.app address; switch it to the custom domain before launch.",
        );
      }
    } catch {
      errors.push("NEXT_PUBLIC_SITE_URL is not a valid URL.");
    }
  }

  const database = values.DATABASE_URL?.trim();
  if (database) {
    try {
      const url = new URL(database);
      if (isLocalHost(url.hostname)) errors.push("DATABASE_URL points at a local database.");
      const ssl = url.searchParams.get("sslmode");
      if (ssl === "disable") errors.push("DATABASE_URL disables TLS (sslmode=disable).");
    } catch {
      errors.push("DATABASE_URL is not a valid URL.");
    }
  }

  // Payment modes: report them, never change them.
  const allowTest = values.ALLOW_TEST_PAYMENTS === "1";
  const stripeSecret = values.STRIPE_SECRET_KEY?.trim() ?? "";
  const stripePublic = values.STRIPE_PUBLISHABLE_KEY?.trim() ?? "";
  const secretLive = stripeSecret.startsWith("sk_live_");
  const publicLive = stripePublic.startsWith("pk_live_");
  if (stripeSecret && stripePublic && secretLive !== publicLive) {
    errors.push(
      "STRIPE_SECRET_KEY and STRIPE_PUBLISHABLE_KEY are from different modes (live vs test).",
    );
  }
  const paypalLive = values.PAYPAL_ENVIRONMENT === "live";
  const testModes = [
    stripeSecret && !secretLive ? "Stripe uses test keys" : null,
    present(values, "PAYPAL_CLIENT_ID") && !paypalLive
      ? "PayPal is in sandbox (PAYPAL_ENVIRONMENT is not live)"
      : null,
  ].filter((mode): mode is string => mode !== null);
  for (const mode of testModes) {
    if (allowTest) {
      warnings.push(`${mode}; customers can't really pay (ALLOW_TEST_PAYMENTS=1).`);
    } else {
      errors.push(
        `${mode}. Switch to live credentials yourself, or set ALLOW_TEST_PAYMENTS=1 for a deliberate test-mode launch.`,
      );
    }
  }
  if (allowTest && testModes.length === 0) {
    warnings.push("ALLOW_TEST_PAYMENTS=1 is set but both providers are live; remove it.");
  }

  for (const [key, why] of Object.entries(RECOMMENDED)) {
    if (!present(values, key)) warnings.push(`${key} is not set: ${why}.`);
  }
  return { errors, warnings };
}

/** True on Vercel production deployments (build and runtime), where the rules apply. */
export function isProductionDeployment(values: Values = process.env) {
  return values.VERCEL_ENV === "production" || values.ENFORCE_PRODUCTION_ENV === "1";
}
