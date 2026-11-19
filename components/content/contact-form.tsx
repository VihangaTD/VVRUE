"use client";

import { CircleAlert, CircleCheck, Loader2, Send } from "lucide-react";
import { useActionState, useId } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BRAND } from "@/lib/brand";
import { submitContactAction, type ContactState } from "@/lib/actions/contact";
import { CONTACT_TOPICS } from "@/lib/validations/contact";
import { cn } from "@/lib/utils";

/**
 * Contact form. Works without JavaScript (Server Action form); errors stay
 * attached to their fields and results are announced politely.
 */
export function ContactForm({
  headingLevel = "h3",
}: {
  /** h3 inside a contact block (under its h2), h2 when the form stands on its own. */
  headingLevel?: "h2" | "h3";
} = {}) {
  const Heading = headingLevel;
  const [state, action, pending] = useActionState<ContactState, FormData>(submitContactAction, {
    status: "idle",
  });
  const id = useId();
  const errors = state.status === "error" ? (state.fieldErrors ?? {}) : {};
  const values = state.status === "error" ? (state.values ?? {}) : {};

  if (state.status === "success") {
    return (
      <p role="status" className="flex gap-3 border border-border bg-card p-5 text-sm">
        <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
        <span>{state.message}</span>
      </p>
    );
  }

  const describedBy = (name: string, hint?: string) =>
    [errors[name] ? `${id}-${name}-error` : null, hint].filter(Boolean).join(" ") || undefined;
  const error = (name: string) =>
    errors[name] ? (
      <p id={`${id}-${name}-error`} className="text-xs text-destructive">
        {errors[name]}
      </p>
    ) : null;
  const label = "text-sm font-medium";

  return (
    <form
      action={action}
      noValidate
      className="relative space-y-4 border border-border p-5 sm:p-6"
      aria-labelledby={`${id}-title`}
    >
      <Heading id={`${id}-title`} className="eyebrow">
        Send us a message
      </Heading>
      {/* Honeypot: hidden from people and assistive tech; bots fill it in. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor={`${id}-company`}>Company</label>
        <input id={`${id}-company`} name="company" tabIndex={-1} autoComplete="off" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor={`${id}-name`} className={label}>
            Name
          </label>
          <Input
            id={`${id}-name`}
            name="name"
            defaultValue={values.name}
            autoComplete="name"
            required
            maxLength={80}
            aria-invalid={Boolean(errors.name) || undefined}
            aria-describedby={describedBy("name")}
          />
          {error("name")}
        </div>
        <div className="space-y-1.5">
          <label htmlFor={`${id}-email`} className={label}>
            Email
          </label>
          <Input
            id={`${id}-email`}
            name="email"
            defaultValue={values.email}
            type="email"
            autoComplete="email"
            required
            aria-invalid={Boolean(errors.email) || undefined}
            aria-describedby={describedBy("email")}
          />
          {error("email")}
        </div>
        <div className="space-y-1.5">
          <label htmlFor={`${id}-topic`} className={label}>
            Topic
          </label>
          <select
            id={`${id}-topic`}
            name="topic"
            required
            defaultValue={values.topic ?? ""}
            aria-invalid={Boolean(errors.topic) || undefined}
            aria-describedby={describedBy("topic")}
            className="h-11 w-full border border-input bg-background px-3 text-sm"
          >
            <option value="" disabled>
              Choose a topic
            </option>
            {CONTACT_TOPICS.map((topic) => (
              <option key={topic} value={topic}>
                {topic}
              </option>
            ))}
          </select>
          {error("topic")}
        </div>
        <div className="space-y-1.5">
          <label htmlFor={`${id}-order`} className={label}>
            Order number <span className="font-normal text-muted-foreground">(optional)</span>
          </label>
          <Input
            id={`${id}-order`}
            name="orderNumber"
            defaultValue={values.orderNumber}
            placeholder={`${BRAND.orderPrefix}-001042`}
            maxLength={20}
            aria-invalid={Boolean(errors.orderNumber) || undefined}
            aria-describedby={describedBy("orderNumber")}
          />
          {error("orderNumber")}
        </div>
      </div>
      <div className="space-y-1.5">
        <label htmlFor={`${id}-message`} className={label}>
          Message
        </label>
        <textarea
          id={`${id}-message`}
          name="message"
          defaultValue={values.message}
          required
          rows={6}
          maxLength={4000}
          aria-invalid={Boolean(errors.message) || undefined}
          aria-describedby={describedBy("message")}
          className={cn(
            "w-full border border-input bg-background px-3 py-2 text-sm",
            errors.message && "border-destructive",
          )}
        />
        {error("message")}
      </div>
      {state.status === "error" ? (
        <p role="alert" className="flex gap-2 text-sm text-destructive">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {state.message}
        </p>
      ) : null}
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? (
          <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
        ) : (
          <Send aria-hidden="true" data-icon="inline-start" />
        )}
        {pending ? "Sending…" : "Send message"}
      </Button>
    </form>
  );
}
