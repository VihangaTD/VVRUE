/**
 * Recovery for a client navigation whose server stream was cut off
 * (React "Connection closed", error #412). Next.js can serve an interrupted
 * payload while a page is being regenerated after an admin change; a normal
 * page load always works, so reload once instead of showing an error page.
 */
// Storage key kept from before the VVRUE rebrand.
const KEY = "vv:stream-recovery";
const WINDOW_MS = 8_000;

export function isInterruptedStream(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /Connection closed|react\.dev\/errors\/412|error #412\b/.test(message);
}

/** Reloads the page once per URL (per 8 s, so it can never loop). Returns true if it did. */
export function recoverFromInterruptedStream(error: unknown): boolean {
  if (typeof window === "undefined" || !isInterruptedStream(error)) return false;
  const url = window.location.href;
  try {
    const last = JSON.parse(window.sessionStorage.getItem(KEY) ?? "null") as {
      url?: string;
      at?: number;
    } | null;
    if (last?.url === url && typeof last.at === "number" && Date.now() - last.at < WINDOW_MS) {
      return false;
    }
    window.sessionStorage.setItem(KEY, JSON.stringify({ url, at: Date.now() }));
  } catch {
    // Storage unavailable (private mode): still reload, the error page is the fallback next time.
  }
  window.location.reload();
  return true;
}
