import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

import { checkProductionEnv, isProductionDeployment } from "@/lib/env-production";

/**
 * Argon2 hashes contain `$`, which .env loaders expand. Values escaped as
 * `\$` (what the hash script prints) arrive unescaped from Next's loader but
 * keep the backslashes from plain dotenv; accept both.
 */
export function normalizePasswordHash(value: string): string {
  return value.trim().replace(/\\\$/g, "$");
}

/**
 * Typed, validated environment variables.
 *
 * Server variables are only readable on the server; touching one from a
 * Client Component throws. Integration keys stay optional here so the
 * foundation runs without third-party accounts, and each integration calls
 * `requireServerEnv` when it is used so a missing key fails loudly instead of
 * silently degrading. Production deployments are held to the stricter rules
 * in `lib/env-production.ts`.
 */
export const env = createEnv({
  server: {
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    /** Runtime connection. In production use the provider's pooled endpoint. */
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    /** Connections per server instance. Keep small on serverless. */
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(50).default(5),

    /** "1" exposes /design-system in production builds (always on in development). */
    ENABLE_DESIGN_SHOWCASE: z.enum(["0", "1"]).optional(),

    // Auth (admin dashboard)
    /** Signs/encrypts admin session cookies and keys credential fingerprints. */
    AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters").optional(),
    /** The single admin account's email. */
    ADMIN_EMAIL: z
      .string()
      .trim()
      .toLowerCase()
      .pipe(z.email({ error: "ADMIN_EMAIL must be an email address" }))
      .optional(),
    /** Argon2id PHC string from `pnpm admin:hash-password`. Never the plain password. */
    ADMIN_PASSWORD_HASH: z
      .string()
      .transform(normalizePasswordHash)
      .refine((value) => value.startsWith("$argon2id$"), {
        error: (issue) =>
          /^=?\d*=\d+,t=\d+,p=\d+/.test(String(issue.input))
            ? "ADMIN_PASSWORD_HASH was mangled by $-expansion. In .env files escape every $ as \\$ (the hash script prints the escaped line)."
            : "ADMIN_PASSWORD_HASH must be an Argon2id hash from `pnpm admin:hash-password`.",
      })
      .optional(),
    /** Bump (any new value) to sign out every admin session. */
    ADMIN_SESSION_VERSION: z.string().trim().min(1).max(64).optional(),

    /** Bearer token required by scheduled jobs (/api/cron/*). */
    CRON_SECRET: z.string().min(16).optional(),

    // Stripe Checkout
    STRIPE_SECRET_KEY: z.string().startsWith("sk_").optional(),
    /** Public key for Stripe.js. Read at runtime and passed to the checkout page. */
    STRIPE_PUBLISHABLE_KEY: z.string().startsWith("pk_").optional(),
    STRIPE_WEBHOOK_SECRET: z.string().startsWith("whsec_").optional(),
    /** Override only for tests/mocks; defaults to Stripe's API host. */
    STRIPE_API_BASE_URL: z.url().optional(),

    // PayPal Orders API
    PAYPAL_CLIENT_ID: z.string().min(1).optional(),
    PAYPAL_CLIENT_SECRET: z.string().min(1).optional(),
    PAYPAL_ENVIRONMENT: z.enum(["sandbox", "live"]).default("sandbox"),
    PAYPAL_WEBHOOK_ID: z.string().min(1).optional(),
    /** Override only for tests/mocks; defaults to PayPal's sandbox or live API. */
    PAYPAL_API_BASE_URL: z.url().optional(),

    // Resend (transactional email)
    RESEND_API_KEY: z.string().startsWith("re_").optional(),
    /** "Store name <orders@your-domain.com>" or a bare address on a domain verified in Resend. */
    EMAIL_FROM: z
      .string()
      .trim()
      .regex(
        /^(?:[^<>@]+<[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>|[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)$/,
        'Use "Name <address@domain>" or address@domain',
      )
      .optional(),
    /** Where "new order" and contact-form notifications go (falls back to Settings → Store). */
    ADMIN_NOTIFICATION_EMAIL: z.email().optional(),
    /** Brand name in emails (falls back to Settings → Store name). */
    STORE_NAME: z.string().trim().min(1).max(60).optional(),
    /**
     * Development/test only: deliver every email to this address instead of the
     * real recipient (the original is shown in the subject). Never set in production.
     */
    EMAIL_TEST_RECIPIENT: z.email().optional(),
    /** Signs review invitation links (falls back to AUTH_SECRET). 32+ characters. */
    REVIEW_TOKEN_SECRET: z
      .string()
      .min(32, "REVIEW_TOKEN_SECRET must be at least 32 characters")
      .optional(),
    /** Signing secret of the Resend webhook (delivery, bounce, complaint events). */
    RESEND_WEBHOOK_SECRET: z.string().startsWith("whsec_").optional(),

    // Cloudinary
    /** Read at runtime by the server. Falls back to NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME, which is fixed at build time. */
    CLOUDINARY_CLOUD_NAME: z.string().min(1).optional(),
    CLOUDINARY_API_KEY: z.string().min(1).optional(),
    CLOUDINARY_API_SECRET: z.string().min(1).optional(),
    /**
     * Root folder for uploads in your Cloudinary account. The default is kept
     * from before the VVRUE rebrand because existing uploads live there.
     */
    CLOUDINARY_UPLOAD_FOLDER: z
      .string()
      .regex(/^[a-z0-9][a-z0-9_-]{0,39}$/, "Use lowercase letters, numbers, - and _")
      .default("vv"),
    /** Override only for tests/mocks; defaults to Cloudinary's API host. */
    CLOUDINARY_API_BASE_URL: z.url().default("https://api.cloudinary.com"),
  },
  client: {
    NEXT_PUBLIC_SITE_URL: z.url().default("http://localhost:3000"),
    NEXT_PUBLIC_DEFAULT_CURRENCY: z
      .string()
      .length(3)
      .transform((value) => value.toUpperCase())
      .default("USD"),
    NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: z.string().min(1).optional(),
  },
  experimental__runtimeEnv: {
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
    NEXT_PUBLIC_DEFAULT_CURRENCY: process.env.NEXT_PUBLIC_DEFAULT_CURRENCY,
    NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME,
  },
  emptyStringAsUndefined: true,
  // A Vercel production deployment refuses to build or boot with unsafe
  // settings: localhost URLs, mock API hosts, the email test recipient,
  // missing secrets, or test payment keys not explicitly allowed.
  createFinalSchema: (shape, isServer) =>
    z.object(shape).superRefine((_values, context) => {
      if (!isServer || !isProductionDeployment()) return;
      for (const message of checkProductionEnv(process.env).errors) {
        context.addIssue({ code: "custom", message });
      }
    }),
  // Lets CI lint/typecheck/build without real secrets. Ignored on production deployments.
  skipValidation: process.env.SKIP_ENV_VALIDATION === "1" && !isProductionDeployment(),
});

type ServerEnv = typeof env;
type OptionalServerKey = {
  [K in keyof ServerEnv]-?: undefined extends ServerEnv[K] ? K : never;
}[keyof ServerEnv] &
  keyof ServerEnv;

/**
 * Returns an optional server variable, throwing a descriptive error when it is
 * missing. Use inside integrations (payments, email, media) at call time.
 */
export function requireServerEnv<K extends OptionalServerKey>(key: K): NonNullable<ServerEnv[K]> {
  const value = env[key];
  if (value === undefined || value === null || value === "") {
    throw new Error(
      `Missing required environment variable "${String(key)}". Add it to your .env file (see .env.example).`,
    );
  }
  return value as NonNullable<ServerEnv[K]>;
}
