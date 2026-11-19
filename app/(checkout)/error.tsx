"use client";

import Link from "next/link";
import { useEffect } from "react";

import { reportClientError } from "@/lib/observability/report-client-error";
import { Container } from "@/components/shared/container";
import { ErrorState } from "@/components/shared/error-state";

export default function CheckoutError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
    reportClientError(error, "checkout");
  }, [error]);

  const digest =
    error instanceof Error && "digest" in error && typeof error.digest === "string"
      ? error.digest
      : undefined;

  return (
    <Container className="max-w-6xl space-y-4 py-10">
      <ErrorState digest={digest} onRetry={retry} />
      <p className="text-center text-sm text-muted-foreground">
        Nothing has been charged.{" "}
        <Link href="/cart" className="underline underline-offset-4">
          Return to your bag
        </Link>
      </p>
    </Container>
  );
}
