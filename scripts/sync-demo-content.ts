/**
 * Re-applies the demo storefront content (homepage sections, announcements,
 * menus, content pages, category/editorial imagery) and demo store settings
 * (shipping, tax, checkout, payments) without re-seeding products, orders, or
 * customers.
 *
 *   pnpm demo:sync-content
 */
import "dotenv/config";

import { prisma } from "../lib/db/prisma";
import { setSetting } from "../lib/services/settings";
import type { SettingKey } from "../lib/validations/settings";
import { DEMO_SETTINGS } from "../prisma/seed/content";
import { syncDemoStorefront } from "../prisma/seed/storefront";

async function main() {
  const result = await prisma.$transaction(
    async (tx) => {
      for (const key of Object.keys(DEMO_SETTINGS) as SettingKey[]) {
        await setSetting(key, DEMO_SETTINGS[key], { description: `Demo ${key} settings` }, tx);
      }
      return syncDemoStorefront(tx);
    },
    { timeout: 30_000 },
  );
  console.warn(
    `Demo settings and storefront content synced (${result.sections} homepage sections).`,
  );
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
