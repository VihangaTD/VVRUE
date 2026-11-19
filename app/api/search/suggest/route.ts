import { type NextRequest } from "next/server";

import { getSearchSuggestions } from "@/lib/storefront/catalog-search";
import { searchQuerySchema } from "@/lib/validations/common";

/**
 * Search-as-you-type suggestions for the overlay. Read-only and cacheable;
 * the query is validated and length-limited before it reaches the database.
 */
export async function GET(request: NextRequest) {
  const parsed = searchQuerySchema.safeParse(request.nextUrl.searchParams.get("q") ?? "");
  if (!parsed.success) {
    return Response.json({ error: "Invalid query" }, { status: 400 });
  }
  const suggestions = await getSearchSuggestions(parsed.data);
  return Response.json(suggestions, {
    headers: { "Cache-Control": "public, max-age=30, stale-while-revalidate=300" },
  });
}
