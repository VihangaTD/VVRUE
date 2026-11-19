import { NextResponse, type NextRequest } from "next/server";

import { ADMIN_COOKIE_NAME, unsealSessionToken } from "@/lib/auth/session-cookie";
import { env } from "@/lib/env";
import { slugExists, type SlugKind } from "@/lib/storefront/slug-registry";

const ROUTES: Array<{ pattern: RegExp; kind: SlugKind }> = [
  { pattern: /^\/products\/([^/]+)\/?$/, kind: "products" },
  { pattern: /^\/collections\/([^/]+)\/?$/, kind: "collections" },
  { pattern: /^\/pages\/([^/]+)\/?$/, kind: "pages" },
];

function isAdminLogin(pathname: string) {
  return pathname === "/admin/login" || pathname === "/admin/login/";
}

/**
 * Optimistic admin gate: requests without a valid, unexpired session seal
 * never reach admin pages (redirected to sign-in) or the admin API (401).
 * It does not consult the database; revocation, expiry, and credential
 * rotation are enforced again by requireAdmin() in every page, action, and
 * route handler.
 */
async function adminGate(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const isApi = pathname.startsWith("/api/admin");

  if (!isApi && isAdminLogin(pathname)) {
    const response = NextResponse.next();
    response.headers.set("Cache-Control", "no-store");
    return response;
  }

  const token = await unsealSessionToken(
    request.cookies.get(ADMIN_COOKIE_NAME)?.value,
    env.AUTH_SECRET,
  );
  if (!token) {
    if (isApi) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
    }
    const login = new URL("/admin/login", request.url);
    if (pathname !== "/admin" && pathname !== "/admin/")
      login.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(login);
  }

  const response = NextResponse.next();
  response.headers.set("Cache-Control", "no-store");
  return response;
}

/**
 * Answers unknown catalog/content slugs with a genuine 404 status. With
 * Partial Prerendering the page shell streams immediately, so a `notFound()`
 * inside the page can only produce a soft 404 (200 + noindex). Rewriting to
 * a path with no route renders the branded not-found page with status 404.
 */
/** Set by `draftMode().enable()` (app/api/admin/preview). */
const DRAFT_MODE_COOKIE = "__prerender_bypass";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname.startsWith("/admin") || pathname.startsWith("/api/admin")) return adminGate(request);
  // Admin previews (Draft Mode) may open unpublished pages; the page itself
  // still decides what to show, so a forged cookie only turns a hard 404 soft.
  if (request.cookies.has(DRAFT_MODE_COOKIE)) return NextResponse.next();

  for (const route of ROUTES) {
    const match = route.pattern.exec(pathname);
    if (!match?.[1]) continue;
    let slug: string;
    try {
      slug = decodeURIComponent(match[1]);
    } catch {
      // Malformed escape (e.g. "%E0%A4%A"): no such page, not a server error.
      return NextResponse.rewrite(new URL("/__not-found", request.url));
    }
    if ((await slugExists(route.kind, slug)) === false) {
      return NextResponse.rewrite(new URL("/__not-found", request.url));
    }
    break;
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/products/:slug",
    "/collections/:slug",
    "/pages/:slug",
    "/admin",
    "/admin/:path*",
    "/api/admin/:path*",
  ],
};
