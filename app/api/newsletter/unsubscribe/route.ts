import { connection } from "next/server";

import { unsubscribeFromNewsletter } from "@/lib/services/newsletter";

/**
 * One-click unsubscribe (RFC 8058) for mail clients' "Unsubscribe" button:
 * `POST /api/newsletter/unsubscribe?token=…` with `List-Unsubscribe=One-Click`.
 * No sign-in or origin check by design: the token is the authorization and
 * unsubscribing is the only thing it can do.
 */
export async function POST(request: Request) {
  await connection();
  const token = new URL(request.url).searchParams.get("token") ?? "";
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(token)) {
    return Response.json({ error: "Invalid link" }, { status: 400 });
  }
  const subscriber = await unsubscribeFromNewsletter(token);
  if (!subscriber) return Response.json({ error: "Invalid link" }, { status: 404 });
  return Response.json({ unsubscribed: true }, { headers: { "Cache-Control": "no-store" } });
}
