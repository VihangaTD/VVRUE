"use client";

import { useEffect } from "react";

import { BRAND } from "@/lib/brand";
import { reportClientError } from "@/lib/observability/report-client-error";
import { recoverFromInterruptedStream } from "@/lib/navigation-recovery";

import "./globals.css";

/**
 * Last-resort boundary when the root layout itself fails. Renders its own
 * document, so it relies only on globals.css and system font fallbacks.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    // A cut-off navigation stream recovers with one full page load.
    if (recoverFromInterruptedStream(error)) return;
    console.error(error);
    reportClientError(error, "global");
  }, [error]);

  return (
    <html lang="en">
      <body className="flex min-h-dvh flex-col items-center justify-center gap-6 px-6 text-center">
        <title>{`Something went wrong | ${BRAND.name}`}</title>
        <p className="eyebrow text-highlight">Error</p>
        <h1 className="display text-6xl">Something went wrong</h1>
        <p className="max-w-md text-sm text-muted-foreground">
          The site hit an unexpected error. Please try again.
        </p>
        <button
          type="button"
          onClick={() => retry()}
          className="eyebrow h-10 bg-primary px-4 text-primary-foreground"
        >
          Try again
        </button>
      </body>
    </html>
  );
}
