"use client";

import { RotateCcw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type ErrorStateProps = {
  title?: string;
  description?: string;
  /** Error digest from Next.js, shown so support can match server logs. */
  digest?: string;
  onRetry?: () => void;
  className?: string;
};

/** Recoverable error block used by error boundaries and failed fetches. */
export function ErrorState({
  title = "Something went wrong",
  description = "We couldn't load this right now. Please try again in a moment.",
  digest,
  onRetry,
  className,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn("flex flex-col items-center gap-5 px-6 py-20 text-center", className)}
    >
      <p className="eyebrow text-highlight">Error</p>
      <h1 className="display text-5xl sm:text-6xl">{title}</h1>
      <p className="max-w-md text-sm text-muted-foreground">{description}</p>
      {onRetry ? (
        <Button onClick={onRetry} variant="outline">
          <RotateCcw data-icon="inline-start" aria-hidden="true" />
          Try again
        </Button>
      ) : null}
      {digest ? (
        <p className="font-mono text-[0.75rem] text-muted-foreground">Ref: {digest}</p>
      ) : null}
    </div>
  );
}
