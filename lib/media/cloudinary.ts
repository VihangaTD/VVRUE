import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { env } from "@/lib/env";
import type { MediaKind } from "@/lib/media/rules";
import { MEDIA_RULES } from "@/lib/media/rules";

/**
 * Minimal Cloudinary REST client (signed uploads, Admin API lookups, and
 * destroy). The API secret is only ever used here, on the server.
 */

export type CloudinaryConfig = {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  rootFolder: string;
  apiBaseUrl: string;
};

export function getCloudinaryConfig(): CloudinaryConfig | null {
  // Server var first: NEXT_PUBLIC_* values are inlined when the app is built.
  const cloudName = env.CLOUDINARY_CLOUD_NAME ?? env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  const apiKey = env.CLOUDINARY_API_KEY;
  const apiSecret = env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret) return null;
  return {
    cloudName,
    apiKey,
    apiSecret,
    rootFolder: env.CLOUDINARY_UPLOAD_FOLDER,
    apiBaseUrl: env.CLOUDINARY_API_BASE_URL.replace(/\/$/, ""),
  };
}

/**
 * Cloudinary request signature: SHA-1 of the alphabetically sorted
 * `key=value` pairs joined with `&`, followed by the API secret.
 * (file, api_key, resource_type, and cloud_name are never signed.)
 */
export function signParams(params: Record<string, string | number>, apiSecret: string): string {
  const payload = Object.keys(params)
    .filter((key) => params[key] !== "" && params[key] !== undefined)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join("&");
  return createHash("sha1").update(`${payload}${apiSecret}`).digest("hex");
}

export type UploadTicket = {
  uploadUrl: string;
  fields: Record<string, string>;
  publicId: string;
  kind: MediaKind;
};

/**
 * Signs one direct browser upload. The public ID (inside our root folder),
 * the allowed formats, and the timestamp are all part of the signature, so
 * the browser can't change where the file goes or what type it is.
 */
export function createUploadTicket(
  config: CloudinaryConfig,
  {
    kind,
    folder,
    formats = MEDIA_RULES[kind].formats,
    now = Date.now(),
  }: { kind: MediaKind; folder: string; formats?: readonly string[]; now?: number },
): UploadTicket {
  const publicId = `${config.rootFolder}/${folder}/${randomBytes(12).toString("hex")}`;
  const params = {
    public_id: publicId,
    timestamp: Math.floor(now / 1000),
    allowed_formats: formats.join(","),
    overwrite: "false",
  };
  return {
    uploadUrl: `${config.apiBaseUrl}/v1_1/${config.cloudName}/${kind}/upload`,
    fields: {
      ...Object.fromEntries(Object.entries(params).map(([key, value]) => [key, String(value)])),
      api_key: config.apiKey,
      signature: signParams(params, config.apiSecret),
    },
    publicId,
    kind,
  };
}

export function isOwnPublicId(config: CloudinaryConfig, publicId: string): boolean {
  const root = config.rootFolder.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^${root}/[a-z0-9/-]{1,120}/[a-f0-9]{24}$`).test(publicId);
}

export type CloudinaryResource = {
  public_id: string;
  resource_type: string;
  format?: string;
  bytes?: number;
  width?: number;
  height?: number;
  duration?: number;
  version?: number;
  secure_url: string;
};

function basicAuth(config: CloudinaryConfig) {
  return `Basic ${Buffer.from(`${config.apiKey}:${config.apiSecret}`).toString("base64")}`;
}

/** Authoritative metadata for an uploaded asset (Admin API), or null if missing. */
export async function fetchResource(
  config: CloudinaryConfig,
  { kind, publicId }: { kind: MediaKind; publicId: string },
): Promise<CloudinaryResource | null> {
  const url = `${config.apiBaseUrl}/v1_1/${config.cloudName}/resources/${kind}/upload/${publicId
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`;
  const response = await fetch(url, {
    headers: { Authorization: basicAuth(config) },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Cloudinary lookup failed (${response.status})`);
  return (await response.json()) as CloudinaryResource;
}

/** Deletes an asset and purges CDN caches. "not found" counts as deleted. */
export async function destroyResource(
  config: CloudinaryConfig,
  { kind, publicId, now = Date.now() }: { kind: MediaKind; publicId: string; now?: number },
): Promise<void> {
  const params = { public_id: publicId, timestamp: Math.floor(now / 1000), invalidate: "true" };
  const body = new URLSearchParams({
    ...Object.fromEntries(Object.entries(params).map(([key, value]) => [key, String(value)])),
    api_key: config.apiKey,
    signature: signParams(params, config.apiSecret),
  });
  const response = await fetch(`${config.apiBaseUrl}/v1_1/${config.cloudName}/${kind}/destroy`, {
    method: "POST",
    body,
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const result = (await response.json().catch(() => ({}))) as { result?: string };
  if (!response.ok || (result.result !== "ok" && result.result !== "not found")) {
    throw new Error(`Cloudinary delete failed (${response.status} ${result.result ?? ""})`.trim());
  }
}
