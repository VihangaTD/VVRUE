"use client";

import { useEffect } from "react";

import { reportClientError } from "@/lib/observability/report-client-error";
import { ErrorState } from "@/components/shared/error-state";

export default function AdminError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
    reportClientError(error, "admin");
  }, [error]);

  const digest =
    error instanceof Error && "digest" in error && typeof error.digest === "string"
      ? error.digest
      : undefined;

  return (
    <ErrorState
      title="Dashboard error"
      description="This admin view failed to load. Retry, or check the server logs using the reference below."
      digest={digest}
      onRetry={retry}
    />
  );
}
