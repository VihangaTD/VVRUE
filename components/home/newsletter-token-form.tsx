"use client";

import Link from "next/link";
import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import type { TokenActionState } from "@/lib/actions/newsletter";

const COPY = {
  confirm: {
    button: "Confirm subscription",
    success: "You're in. Watch your inbox for the next drop.",
    invalid: "This confirmation link is invalid or has already been used.",
  },
  unsubscribe: {
    button: "Unsubscribe",
    success: "You've been unsubscribed. No more emails from us.",
    invalid: "This unsubscribe link is invalid.",
  },
} as const;

/**
 * Requires an explicit click rather than acting on page load, so email link
 * scanners that prefetch URLs can't confirm or unsubscribe on someone's behalf.
 */
export function NewsletterTokenForm({
  token,
  mode,
  action,
}: {
  token: string;
  mode: keyof typeof COPY;
  action: (state: TokenActionState, formData: FormData) => Promise<TokenActionState>;
}) {
  const [state, formAction, pending] = useActionState<TokenActionState, FormData>(action, {
    status: "idle",
  });
  const copy = COPY[mode];

  if (state.status === "success" || state.status === "invalid") {
    return (
      <div role="status" className="space-y-6">
        <p className="text-lg">{state.status === "success" ? copy.success : copy.invalid}</p>
        <Button asChild variant="outline">
          <Link href="/">Back to the store</Link>
        </Button>
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="token" value={token} />
      <Button type="submit" size="lg" disabled={pending || !token}>
        {pending ? "Working…" : copy.button}
      </Button>
      {state.status === "error" ? (
        <p role="alert" className="text-sm text-destructive">
          Something went wrong. Please try again.
        </p>
      ) : null}
    </form>
  );
}
