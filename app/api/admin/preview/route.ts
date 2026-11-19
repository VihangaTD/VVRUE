import { draftMode } from "next/headers";

import { adminRoute } from "@/lib/auth/admin-route";
import { safePreviewPath } from "@/lib/storefront/preview";

/**
 * Turns on Draft Mode for this admin's browser and opens a storefront page
 * with unpublished content. Only signed-in admins can get the bypass cookie.
 */
export const GET = adminRoute(async (request) => {
  const path = safePreviewPath(new URL(request.url).searchParams.get("path"));
  (await draftMode()).enable();
  return new Response(null, { status: 307, headers: { Location: path } });
});
