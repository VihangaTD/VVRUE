"use client";

import { useEffect } from "react";

import { reportClientError } from "@/lib/observability/report-client-error";
import { Container } from "@/components/shared/container";
import { ErrorState } from "@/components/shared/error-state";
import { recoverFromInterruptedStream } from "@/lib/navigation-recovery";

export default function StoreError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    // A cut-off navigation stream recovers with one full page load.
    if (recoverFromInterruptedStream(error)) return;
    console.error(error);
    reportClientError(error, "store");
  }, [error]);

  const digest =
    error instanceof Error && "digest" in error && typeof error.digest === "string"
      ? error.digest
      : undefined;

  return (
    <Container>
      <ErrorState digest={digest} onRetry={retry} />
    </Container>
  );
}
