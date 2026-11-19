import "server-only";

import Stripe from "stripe";

import { env } from "@/lib/env";

let client: Stripe | null = null;

/** True when card payments can run: secret, publishable, and webhook keys are all set. */
export function isStripeConfigured() {
  return Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_PUBLISHABLE_KEY && env.STRIPE_WEBHOOK_SECRET);
}

/**
 * Server-side Stripe client (secret key). Never imported by client code.
 * `STRIPE_API_BASE_URL` points it at a local mock in tests.
 */
export function getStripe(): Stripe {
  if (!env.STRIPE_SECRET_KEY) throw new Error("Stripe is not configured (STRIPE_SECRET_KEY)");
  if (!client) {
    const base = env.STRIPE_API_BASE_URL ? new URL(env.STRIPE_API_BASE_URL) : null;
    client = new Stripe(env.STRIPE_SECRET_KEY, {
      maxNetworkRetries: 2,
      timeout: 20_000,
      appInfo: { name: "vvrue-store" },
      ...(base
        ? {
            host: base.hostname,
            port: base.port || (base.protocol === "https:" ? 443 : 80),
            protocol: base.protocol === "https:" ? "https" : "http",
          }
        : {}),
    });
  }
  return client;
}

/** Public key for Stripe.js (safe to send to the browser). */
export function stripePublishableKey() {
  return env.STRIPE_PUBLISHABLE_KEY ?? null;
}

/** Verifies a webhook's signature and parses it. Throws on a bad signature. */
export function constructStripeEvent(rawBody: string, signature: string) {
  if (!env.STRIPE_WEBHOOK_SECRET) throw new Error("Stripe webhook secret is not configured");
  return getStripe().webhooks.constructEvent(rawBody, signature, env.STRIPE_WEBHOOK_SECRET);
}

/** For tests only. */
export function resetStripeClient() {
  client = null;
}
