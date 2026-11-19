import "server-only";

import { cookies } from "next/headers";

import { env } from "@/lib/env";

export const CART_COOKIE = "vv_cart";

/** The cart token lives only in an httpOnly cookie; client JavaScript never sees it. */
export async function readCartToken(): Promise<string | null> {
  const value = (await cookies()).get(CART_COOKIE)?.value;
  return value && /^[A-Za-z0-9_-]{16,128}$/.test(value) ? value : null;
}

export async function writeCartToken(token: string, expiresAt: Date) {
  (await cookies()).set(CART_COOKIE, token, {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}
