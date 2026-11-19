/**
 * Structured, redacting server logger.
 *
 * - Same call shape as `console.error("[scope] message", error, context)`.
 * - Production writes one JSON line per entry (easy for log drains such as
 *   Vercel, Datadog, or CloudWatch to parse); development prints readably.
 * - Secrets and personal data are masked before anything is written: keys
 *   like password/token/secret/authorization/cookie/signature, API-key
 *   shaped strings (sk_, pk_, whsec_, re_, Bearer), token query params, and
 *   email addresses.
 * - Errors (and warnings when LOG_LEVEL=warn) are also sent to
 *   MONITORING_WEBHOOK_URL when it's set: a generic JSON POST that alerting
 *   tools and error trackers can ingest. Sending never throws or blocks for
 *   long.
 */

import { afterResponse } from "@/lib/observability/after-response";

type Level = "debug" | "info" | "warn" | "error";

const LEVELS: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

const SENSITIVE_KEY =
  /pass(word)?|secret|token|authorization|cookie|signature|api[-_]?key|credential|card|cvc|iban|hash/i;

const PATTERNS: Array<[RegExp, string]> = [
  [/\b(sk|pk|rk)_(live|test)_[A-Za-z0-9]{8,}/g, "$1_$2_[redacted]"],
  [/\bwhsec_[A-Za-z0-9+/=]{8,}/g, "whsec_[redacted]"],
  [/\bre_[A-Za-z0-9_]{12,}/g, "re_[redacted]"],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "Bearer [redacted]"],
  [/\bBasic\s+[A-Za-z0-9+/=]{8,}/gi, "Basic [redacted]"],
  [/([?&](?:token|session_id|code|key|signature)=)[^&\s"']+/gi, "$1[redacted]"],
  [/postgres(?:ql)?:\/\/[^\s"']+/gi, "postgres://[redacted]"],
  [/([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g, "$1***@$2"],
];

export function redactText(value: string): string {
  let text = value;
  for (const [pattern, replacement] of PATTERNS) text = text.replace(pattern, replacement);
  return text;
}

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[truncated]";
  if (typeof value === "string") return redactText(value).slice(0, 4000);
  if (typeof value !== "object" || value === null) return value;
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactText(value.message),
      ...("code" in value && typeof value.code === "string" ? { code: value.code } : {}),
      ...("digest" in value && typeof value.digest === "string" ? { digest: value.digest } : {}),
      stack: value.stack ? redactText(value.stack).split("\n").slice(0, 8).join("\n") : undefined,
    };
  }
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => redact(item, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value).slice(0, 50)) {
    out[key] = SENSITIVE_KEY.test(key) ? "[redacted]" : redact(item, depth + 1);
  }
  return out;
}

function minimumLevel(): number {
  const configured = (process.env.LOG_LEVEL ?? "").toLowerCase() as Level;
  return LEVELS[configured] ?? (process.env.NODE_ENV === "production" ? LEVELS.info : LEVELS.debug);
}

function alertLevel(): number {
  return process.env.MONITORING_LEVEL === "warn" ? LEVELS.warn : LEVELS.error;
}

/** Splits console-style arguments into a message and a context object. */
function normalize(args: unknown[]) {
  const [first, ...rest] = args;
  const message = typeof first === "string" ? first : first instanceof Error ? first.message : "";
  const extras = typeof first === "string" ? rest : args;
  const context: Record<string, unknown> = {};
  extras.forEach((item, index) => {
    if (item instanceof Error) context.error = item;
    else if (item && typeof item === "object" && !Array.isArray(item)) Object.assign(context, item);
    else context[`arg${index}`] = item;
  });
  return { message: redactText(message), context: redact(context) as Record<string, unknown> };
}

async function notify(entry: Record<string, unknown>) {
  const url = process.env.MONITORING_WEBHOOK_URL;
  if (!url || typeof fetch !== "function") return;
  try {
    await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(process.env.MONITORING_WEBHOOK_TOKEN
          ? { Authorization: `Bearer ${process.env.MONITORING_WEBHOOK_TOKEN}` }
          : {}),
      },
      body: JSON.stringify(entry),
      signal: AbortSignal.timeout(2000),
      cache: "no-store",
    });
  } catch {
    // Monitoring must never take the app down with it.
  }
}

function write(level: Level, args: unknown[]) {
  if (LEVELS[level] < minimumLevel()) return;
  const { message, context } = normalize(args);
  const entry = {
    level,
    time: new Date().toISOString(),
    message,
    ...(Object.keys(context).length ? { context } : {}),
    service: "vvrue",
    env: process.env.VERCEL_ENV ?? process.env.NODE_ENV,
  };
  // eslint-disable-next-line no-console -- the logger is the one place that writes to the console.
  const sink = level === "error" ? console.error : level === "warn" ? console.warn : console.info;
  if (process.env.NODE_ENV === "production" || process.env.LOG_FORMAT === "json") {
    sink(JSON.stringify(entry));
  } else {
    sink(`[${level}] ${message}`, ...(Object.keys(context).length ? [context] : []));
  }
  // After the response, so serverless doesn't drop the alert mid-request.
  if (LEVELS[level] >= alertLevel()) afterResponse(() => notify(entry));
}

export const logger = {
  debug: (...args: unknown[]) => write("debug", args),
  info: (...args: unknown[]) => write("info", args),
  warn: (...args: unknown[]) => write("warn", args),
  error: (...args: unknown[]) => write("error", args),
};
