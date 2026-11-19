import "server-only";

import { env } from "@/lib/env";

/**
 * Minimal PayPal REST client (Orders v2, Payments v2, webhook verification).
 * Uses fetch with OAuth client credentials; the secret never leaves the
 * server. Every mutating call sends a PayPal-Request-Id for idempotency.
 */

const API_BASE = {
  sandbox: "https://api-m.sandbox.paypal.com",
  live: "https://api-m.paypal.com",
} as const;

export class PayPalError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** PayPal issue codes, e.g. "INSTRUMENT_DECLINED", "ORDER_ALREADY_CAPTURED". */
    readonly issues: string[],
    readonly debugId?: string,
  ) {
    super(message);
    this.name = "PayPalError";
  }
}

export function isPayPalConfigured() {
  return Boolean(env.PAYPAL_CLIENT_ID && env.PAYPAL_CLIENT_SECRET && env.PAYPAL_WEBHOOK_ID);
}

/** Public client id for the PayPal JS SDK (safe to send to the browser). */
export function paypalClientId() {
  return env.PAYPAL_CLIENT_ID ?? null;
}

/** The PayPal JS SDK v6 environment matching the REST environment. */
export function paypalSdkEnvironment(): "sandbox" | "production" {
  return env.PAYPAL_ENVIRONMENT === "live" ? "production" : "sandbox";
}

function baseUrl() {
  return env.PAYPAL_API_BASE_URL ?? API_BASE[env.PAYPAL_ENVIRONMENT];
}

let cachedToken: { value: string; expiresAt: number } | null = null;

async function accessToken(force = false): Promise<string> {
  if (!env.PAYPAL_CLIENT_ID || !env.PAYPAL_CLIENT_SECRET) {
    throw new Error("PayPal is not configured (PAYPAL_CLIENT_ID / PAYPAL_CLIENT_SECRET)");
  }
  if (!force && cachedToken && cachedToken.expiresAt > Date.now() + 60_000) {
    return cachedToken.value;
  }
  const credentials = Buffer.from(`${env.PAYPAL_CLIENT_ID}:${env.PAYPAL_CLIENT_SECRET}`).toString(
    "base64",
  );
  const response = await fetch(`${baseUrl()}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${credentials}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
    cache: "no-store",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new PayPalError("PayPal authentication failed", response.status, []);
  }
  const json = (await response.json()) as { access_token: string; expires_in: number };
  cachedToken = { value: json.access_token, expiresAt: Date.now() + json.expires_in * 1000 };
  return cachedToken.value;
}

/** A hung PayPal call must not hold the function until its max duration. */
const REQUEST_TIMEOUT_MS = 15_000;

async function request<T>(
  method: "GET" | "POST",
  path: string,
  { body, rawBody, requestId }: { body?: unknown; rawBody?: string; requestId?: string } = {},
  retried = false,
): Promise<T> {
  const response = await fetch(`${baseUrl()}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${await accessToken(retried)}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
      ...(requestId ? { "PayPal-Request-Id": requestId } : {}),
    },
    body: rawBody ?? (body === undefined ? undefined : JSON.stringify(body)),
    cache: "no-store",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (response.status === 401 && !retried)
    return request<T>(method, path, { body, rawBody, requestId }, true);
  const text = await response.text();
  const json: unknown = text ? JSON.parse(text) : {};
  if (!response.ok) {
    const error = json as {
      message?: string;
      name?: string;
      debug_id?: string;
      details?: Array<{ issue?: string }>;
    };
    const issues = (error.details ?? []).map((detail) => detail.issue ?? "").filter(Boolean);
    throw new PayPalError(
      error.message ?? error.name ?? `PayPal request failed (${response.status})`,
      response.status,
      issues.length ? issues : error.name ? [error.name] : [],
      error.debug_id,
    );
  }
  return json as T;
}

export type PayPalMoney = { currency_code: string; value: string };

export type PayPalCapture = {
  id: string;
  status: "COMPLETED" | "DECLINED" | "PARTIALLY_REFUNDED" | "PENDING" | "REFUNDED" | "FAILED";
  amount: PayPalMoney;
  custom_id?: string;
  invoice_id?: string;
  supplementary_data?: { related_ids?: { order_id?: string } };
  status_details?: { reason?: string };
};

export type PayPalOrder = {
  id: string;
  status: "CREATED" | "SAVED" | "APPROVED" | "VOIDED" | "COMPLETED" | "PAYER_ACTION_REQUIRED";
  purchase_units?: Array<{
    reference_id?: string;
    custom_id?: string;
    amount?: PayPalMoney;
    payments?: { captures?: PayPalCapture[] };
  }>;
};

export type PayPalRefund = {
  id: string;
  status: "CANCELLED" | "FAILED" | "PENDING" | "COMPLETED";
  amount: PayPalMoney;
  custom_id?: string;
  links?: Array<{ rel: string; href: string }>;
};

export const paypal = {
  createOrder(body: unknown, requestId: string) {
    return request<PayPalOrder>("POST", "/v2/checkout/orders", { body, requestId });
  },
  getOrder(id: string) {
    return request<PayPalOrder>("GET", `/v2/checkout/orders/${encodeURIComponent(id)}`);
  },
  captureOrder(id: string, requestId: string) {
    return request<PayPalOrder>("POST", `/v2/checkout/orders/${encodeURIComponent(id)}/capture`, {
      body: {},
      requestId,
    });
  },
  refundCapture(captureId: string, body: unknown, requestId: string) {
    return request<PayPalRefund>(
      "POST",
      `/v2/payments/captures/${encodeURIComponent(captureId)}/refund`,
      { body, requestId },
    );
  },
  /**
   * Asks PayPal whether a webhook delivery is genuine (signature, cert,
   * webhook id). `rawEvent` is the request body exactly as received: it's
   * spliced in unparsed, since re-serializing can change the signed bytes.
   */
  async verifyWebhook(headers: Headers, rawEvent: string) {
    if (!env.PAYPAL_WEBHOOK_ID) throw new Error("PayPal webhook id is not configured");
    const header = (name: string) => headers.get(name) ?? "";
    const fields = JSON.stringify({
      auth_algo: header("paypal-auth-algo"),
      cert_url: header("paypal-cert-url"),
      transmission_id: header("paypal-transmission-id"),
      transmission_sig: header("paypal-transmission-sig"),
      transmission_time: header("paypal-transmission-time"),
      webhook_id: env.PAYPAL_WEBHOOK_ID,
    });
    const result = await request<{ verification_status: "SUCCESS" | "FAILURE" }>(
      "POST",
      "/v1/notifications/verify-webhook-signature",
      { rawBody: `${fields.slice(0, -1)},"webhook_event":${rawEvent.trim()}}` },
    );
    return result.verification_status === "SUCCESS";
  },
};

/** For tests only. */
export function resetPayPalToken() {
  cachedToken = null;
}
