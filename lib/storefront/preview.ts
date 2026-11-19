/**
 * Paths a preview may open: storefront pages only (never the admin or APIs,
 * never another origin), so the preview link can't be turned into an open redirect.
 */
export function safePreviewPath(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\"))
    return "/";
  const path = value.split("#")[0] ?? "/";
  if (/^\/(admin|api)(\/|$|\?)/.test(path)) return "/";
  return path.slice(0, 500);
}
