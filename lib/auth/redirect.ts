/** Where to send an admin after sign-in when no valid `next` is given. */
export const ADMIN_HOME = "/admin/dashboard";

/**
 * Accepts only same-site admin paths ("/admin/..."), never the login page
 * itself, protocol-relative URLs, or backslash tricks, so `?next=` can't be
 * used as an open redirect.
 */
export function safeAdminNext(next: unknown): string {
  if (typeof next !== "string" || next.length > 512) return ADMIN_HOME;
  if (!/^\/admin(\/|$|\?)/.test(next)) return ADMIN_HOME;
  if (next.includes("\\") || next.includes("//") || /[\u0000-\u001f]/.test(next)) return ADMIN_HOME;
  if (/^\/admin\/login(\/|$|\?)/.test(next)) return ADMIN_HOME;
  return next === "/admin" ? ADMIN_HOME : next;
}
