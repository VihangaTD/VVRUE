import "server-only";

import { readFile } from "node:fs/promises";
import { join } from "node:path";

import type { BrandImage } from "@/lib/brand";

const TYPES: Record<string, string> = {
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

/**
 * Reads an official brand file from /public as a data URI, for generated
 * images (share card, app icon) that can't fetch from the site while it builds.
 * Returns null when the file isn't there, so callers fall back to placeholders.
 */
export async function brandImageDataUri(image: BrandImage | null): Promise<string | null> {
  if (!image) return null;
  const type = TYPES[image.src.split(".").pop()?.toLowerCase() ?? ""];
  if (!type) return null;
  try {
    const file = await readFile(join(process.cwd(), "public", image.src));
    return `data:${type};base64,${file.toString("base64")}`;
  } catch {
    return null;
  }
}
