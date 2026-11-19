import { execSync } from "node:child_process";

/**
 * Before the suite: release holds left by earlier e2e shoppers and restock
 * the variant they buy (scripts/e2e-reset-shopper-stock.ts). Skipped when
 * testing an external server (PLAYWRIGHT_BASE_URL), whose data isn't ours.
 */
export default function globalSetup() {
  if (process.env.PLAYWRIGHT_BASE_URL) return;
  execSync("pnpm -s tsx --conditions=react-server scripts/e2e-reset-shopper-stock.ts", {
    stdio: "inherit",
  });
}
