import { draftMode } from "next/headers";

import { safePreviewPath } from "@/lib/storefront/preview";

/** Leaves Draft Mode (back to the published site). Safe for anyone to call. */
export async function GET(request: Request) {
  (await draftMode()).disable();
  const path = safePreviewPath(new URL(request.url).searchParams.get("path"));
  return new Response(null, {
    status: 307,
    headers: { Location: path, "Cache-Control": "no-store" },
  });
}
