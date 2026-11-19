"use client";

import { ArrowRight, Check, Loader2 } from "lucide-react";
import Link from "next/link";
import { useActionState, useId } from "react";

import { subscribeToNewsletterAction, type NewsletterState } from "@/lib/actions/newsletter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { NEWSLETTER_CONSENT_TEXT } from "@/lib/validations/newsletter";

/**
 * Vintage "zine subscription card" signup. Works without JavaScript
 * (progressive enhancement via a Server Action form), announces results
 * politely, and keeps errors attached to the field.
 */
export type NewsletterCopy = {
  eyebrow: string;
  badge: string;
  buttonLabel: string;
  finePrint: string;
};

export function NewsletterSection({
  heading,
  body,
  source,
  copy,
}: {
  heading: string;
  body: string | null;
  source: string;
  copy: NewsletterCopy;
}) {
  const [state, action, pending] = useActionState<NewsletterState, FormData>(
    subscribeToNewsletterAction,
    {
      status: "idle",
    },
  );
  const id = useId();
  const emailId = `${id}-email`;
  const errorId = `${id}-error`;
  const fieldError = state.status === "error" ? state.fieldError : undefined;
  const consentError = state.status === "error" ? state.consentError : undefined;
  const typedEmail = state.status === "error" ? state.email : undefined;
  const consentId = `${id}-consent`;

  return (
    <section aria-labelledby={`${id}-title`} className="dark py-16 sm:py-24">
      <div className="mx-auto max-w-[90rem] px-4 sm:px-6 lg:px-10">
        <div className="relative mx-auto max-w-6xl border border-foreground/25 p-6 outline outline-1 outline-offset-[6px] outline-foreground/15 sm:p-12">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dashed border-foreground/25 pb-5">
            {copy.eyebrow ? <p className="eyebrow text-muted-foreground">{copy.eyebrow}</p> : null}
            {copy.badge ? <p className="eyebrow text-highlight">{copy.badge}</p> : null}
          </div>

          <div className="grid gap-10 pt-8 lg:grid-cols-[1.1fr_1fr] lg:items-end lg:gap-16">
            <div className="space-y-4">
              <h2 id={`${id}-title`} className="display text-[clamp(3rem,8vw,6rem)]">
                {heading}
              </h2>
              {body ? (
                <p className="max-w-sm font-serif text-xl leading-snug text-foreground/85 italic">
                  {body}
                </p>
              ) : null}
            </div>

            {state.status === "success" ? (
              <div role="status" className="space-y-3 border border-foreground/25 p-5">
                <p className="flex items-center gap-2 font-medium">
                  <Check aria-hidden="true" className="size-4 text-highlight" />
                  {state.message}
                </p>
                {state.devNote ? (
                  <p className="text-xs text-muted-foreground">{state.devNote}</p>
                ) : null}
              </div>
            ) : (
              <form action={action} className="space-y-3" noValidate>
                <input type="hidden" name="source" value={source} />
                {/* Honeypot: hidden from people and assistive tech. */}
                <div
                  aria-hidden="true"
                  className="absolute -left-[9999px] h-px w-px overflow-hidden"
                >
                  <label>
                    Company
                    <input type="text" name="company" tabIndex={-1} autoComplete="off" />
                  </label>
                </div>
                <label htmlFor={emailId} className="eyebrow block text-muted-foreground">
                  Email address
                </label>
                <div className="flex flex-col gap-2 xs:flex-row">
                  <Input
                    id={emailId}
                    name="email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    required
                    defaultValue={typedEmail}
                    placeholder="you@example.com"
                    aria-invalid={fieldError ? true : undefined}
                    aria-describedby={fieldError || state.status === "error" ? errorId : undefined}
                    className="h-12 flex-1 border-foreground/40 bg-transparent placeholder:text-foreground/40"
                  />
                  <Button
                    type="submit"
                    size="lg"
                    variant="highlight"
                    disabled={pending}
                    className="xs:w-auto"
                  >
                    {pending ? (
                      <Loader2
                        data-icon="inline-start"
                        aria-hidden="true"
                        className="animate-spin"
                      />
                    ) : null}
                    {pending ? "Joining…" : copy.buttonLabel}
                    {pending ? null : <ArrowRight data-icon="inline-end" aria-hidden="true" />}
                  </Button>
                </div>
                <div className="flex items-start gap-2 text-xs">
                  <input
                    id={consentId}
                    type="checkbox"
                    name="consent"
                    value="yes"
                    required
                    aria-invalid={consentError ? true : undefined}
                    aria-describedby={consentError ? errorId : undefined}
                    className="mt-0.5 size-4 shrink-0 accent-[var(--highlight)]"
                  />
                  <label htmlFor={consentId} className="leading-relaxed text-foreground/85">
                    {NEWSLETTER_CONSENT_TEXT}{" "}
                    <Link href="/pages/privacy" className="underline underline-offset-2">
                      Privacy policy
                    </Link>
                  </label>
                </div>
                <p
                  id={errorId}
                  role={state.status === "error" ? "alert" : undefined}
                  className={cn(
                    "text-xs",
                    state.status === "error" ? "text-destructive" : "text-muted-foreground",
                  )}
                >
                  {state.status === "error" ? state.message : copy.finePrint}
                </p>
              </form>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
