/**
 * Checks a production configuration before deploying.
 *
 *   vercel env pull .env.production.local --environment=production
 *   pnpm check:production-env .env.production.local
 *
 * Without a file it checks the current process environment. Exits 1 when the
 * deployment would be refused. It only reads values and prints key names,
 * never the secrets themselves, and never changes a payment mode.
 */
import { readFileSync } from "node:fs";

import { parse } from "dotenv";

import { checkProductionEnv } from "../lib/env-production";

const file = process.argv[2];
const values: Record<string, string | undefined> = file
  ? parse(readFileSync(file, "utf8"))
  : { ...process.env };

const { errors, warnings } = checkProductionEnv(values);
const print = (line: string) =>
  process.stdout.write(`${line}
`);

const stripe = values.STRIPE_SECRET_KEY?.startsWith("sk_live_") ? "live" : "test";
const paypal = values.PAYPAL_ENVIRONMENT === "live" ? "live" : "sandbox";
print(`Checking ${file ?? "the current environment"}`);
print(`  Stripe: ${stripe} · PayPal: ${paypal} · Site: ${values.NEXT_PUBLIC_SITE_URL ?? "—"}`);

for (const warning of warnings) print(`  warn   ${warning}`);
for (const error of errors) print(`  ERROR  ${error}`);

if (errors.length > 0) {
  print(`\n${errors.length} problem(s): a production deployment would be refused.`);
  process.exit(1);
}
print(`\nOK${warnings.length ? ` with ${warnings.length} warning(s)` : ""}.`);
