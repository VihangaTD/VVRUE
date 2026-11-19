import "server-only";

import { prisma } from "@/lib/db/prisma";
import type { DbClient } from "@/lib/db/types";
import type { Prisma } from "@/lib/generated/prisma/client";
import {
  settingDefaults,
  settingSchemas,
  type SettingKey,
  type SettingValue,
} from "@/lib/validations/settings";

/**
 * Reads a typed setting. Missing rows fall back to defaults; a row that fails
 * validation throws, because silently using defaults could misprice orders.
 */
export async function getSetting<K extends SettingKey>(
  key: K,
  db: DbClient = prisma,
): Promise<SettingValue<K>> {
  const row = await db.siteSetting.findUnique({ where: { key } });
  if (!row) return settingDefaults[key];

  const parsed = settingSchemas[key].safeParse(row.value);
  if (!parsed.success) {
    throw new Error(`SiteSetting "${key}" is invalid: ${parsed.error.message}`);
  }
  return parsed.data as SettingValue<K>;
}

export async function getSettings<const K extends readonly SettingKey[]>(
  keys: K,
  db: DbClient = prisma,
): Promise<{ [P in K[number]]: SettingValue<P> }> {
  const entries = await Promise.all(keys.map(async (key) => [key, await getSetting(key, db)]));
  return Object.fromEntries(entries) as { [P in K[number]]: SettingValue<P> };
}

/** Validates and saves a setting. Call only after admin authorization. */
export async function setSetting<K extends SettingKey>(
  key: K,
  value: unknown,
  options: { adminUserId?: string; description?: string } = {},
  db: DbClient = prisma,
): Promise<SettingValue<K>> {
  const parsed = settingSchemas[key].parse(value) as SettingValue<K>;
  const json = parsed as Prisma.InputJsonValue;
  await db.siteSetting.upsert({
    where: { key },
    create: {
      key,
      value: json,
      description: options.description,
      updatedById: options.adminUserId,
    },
    update: { value: json, updatedById: options.adminUserId },
  });
  return parsed;
}
