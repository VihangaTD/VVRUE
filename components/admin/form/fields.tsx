"use client";

import { useId } from "react";
import { Controller, get, useFormContext, useWatch } from "react-hook-form";

import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

/** Dotted field path in the surrounding react-hook-form form. */
export type FormField = string;

export function useFieldError(name: string): string | undefined {
  const {
    formState: { errors },
  } = useFormContext();
  const error: unknown = get(errors, name);
  if (
    error &&
    typeof error === "object" &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    return error.message;
  }
  // Array-level errors (e.g. "Add at least one variant") sit on .root.
  const root: unknown = get(errors, `${name}.root`);
  return root && typeof root === "object" && "message" in root && typeof root.message === "string"
    ? root.message
    : undefined;
}

export function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? (
    <p id={id} className="text-xs text-destructive">
      {message}
    </p>
  ) : null;
}

export function Field({
  label,
  hint,
  error,
  htmlFor,
  className,
  children,
}: {
  label: string;
  hint?: React.ReactNode;
  error?: string;
  htmlFor: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={htmlFor} className="block text-xs font-medium">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${htmlFor}-error`} className="text-xs text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

export function TextField({
  name,
  label,
  hint,
  className,
  ...props
}: { name: FormField; label: string; hint?: React.ReactNode; className?: string } & Omit<
  React.ComponentProps<"input">,
  "name" | "id"
>) {
  const id = useId();
  const { register } = useFormContext();
  const error = useFieldError(name);
  return (
    <Field label={label} hint={hint} error={error} htmlFor={id} className={className}>
      <Input
        id={id}
        {...register(name)}
        {...props}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className="bg-card"
      />
    </Field>
  );
}

export function TextAreaField({
  name,
  label,
  hint,
  rows = 4,
  maxLength,
  className,
}: {
  name: FormField;
  label: string;
  hint?: React.ReactNode;
  rows?: number;
  maxLength?: number;
  className?: string;
}) {
  const id = useId();
  const { register } = useFormContext();
  const error = useFieldError(name);
  const value: unknown = useWatch({ name });
  const length = typeof value === "string" ? value.length : 0;
  return (
    <Field
      label={label}
      hint={
        maxLength ? (
          <span className="flex justify-between gap-2">
            <span>{hint}</span>
            <span className={cn("font-mono", length > maxLength && "text-destructive")}>
              {length}/{maxLength}
            </span>
          </span>
        ) : (
          hint
        )
      }
      error={error}
      htmlFor={id}
      className={className}
    >
      <Textarea
        id={id}
        rows={rows}
        {...register(name)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className="bg-card"
      />
    </Field>
  );
}

/** Whole-number input; the form value is a number (empty → NaN, which schemas treat as blank). */
export function NumberField({
  name,
  label,
  hint,
  className,
  suffix,
  ...props
}: {
  name: FormField;
  label: string;
  hint?: React.ReactNode;
  className?: string;
  suffix?: string;
} & Omit<React.ComponentProps<"input">, "name" | "id" | "type">) {
  const id = useId();
  const { register } = useFormContext();
  const error = useFieldError(name);
  return (
    <Field label={label} hint={hint} error={error} htmlFor={id} className={className}>
      <div className="relative">
        <Input
          id={id}
          type="number"
          inputMode="numeric"
          {...register(name, { valueAsNumber: true })}
          {...props}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className={cn("bg-card font-mono", suffix && "pr-10")}
        />
        {suffix ? (
          <span className="pointer-events-none absolute inset-y-0 right-3 grid place-items-center font-mono text-xs text-muted-foreground">
            {suffix}
          </span>
        ) : null}
      </div>
    </Field>
  );
}

/** Major-unit price input ("38.00"); the schema converts to minor units. */
export function MoneyField({
  name,
  label,
  hint,
  currency,
  className,
  placeholder,
}: {
  name: FormField;
  label: string;
  hint?: React.ReactNode;
  currency: string;
  className?: string;
  placeholder?: string;
}) {
  const id = useId();
  const { register } = useFormContext();
  const error = useFieldError(name);
  return (
    <Field label={label} hint={hint} error={error} htmlFor={id} className={className}>
      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 left-3 grid place-items-center font-mono text-xs text-muted-foreground">
          {currency}
        </span>
        <Input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          placeholder={placeholder ?? "0.00"}
          {...register(name)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className="bg-card pl-12 font-mono"
        />
      </div>
    </Field>
  );
}

export function CheckboxField({
  name,
  label,
  description,
}: {
  name: FormField;
  label: string;
  description?: string;
}) {
  const { register } = useFormContext();
  return (
    <label className="flex cursor-pointer items-start gap-3 py-1.5">
      <input
        type="checkbox"
        {...register(name)}
        className="mt-0.5 size-4 accent-[var(--foreground)]"
      />
      <span className="space-y-0.5">
        <span className="block text-sm">{label}</span>
        {description ? (
          <span className="block text-xs text-muted-foreground">{description}</span>
        ) : null}
      </span>
    </label>
  );
}

export function EditorSection({
  id,
  title,
  description,
  children,
  actions,
}: {
  id?: string;
  title: string;
  description?: string;
  children: React.ReactNode;
  actions?: React.ReactNode;
}) {
  const headingId = useId();
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className="scroll-mt-20 space-y-4 border border-border bg-card/60 p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <h2 id={headingId} className="text-sm font-semibold">
            {title}
          </h2>
          {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

export const selectClass =
  "h-10 w-full border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring/50 aria-invalid:border-destructive";

/** Native select bound to the form. `numeric` stores the option as a number. */
export function SelectField({
  name,
  label,
  hint,
  options,
  numeric = false,
  className,
}: {
  name: FormField;
  label: string;
  hint?: React.ReactNode;
  options: ReadonlyArray<{ value: string | number; label: string }>;
  numeric?: boolean;
  className?: string;
}) {
  const id = useId();
  const { register } = useFormContext();
  const error = useFieldError(name);
  return (
    <Field label={label} hint={hint} error={error} htmlFor={id} className={className}>
      <select
        id={id}
        {...register(name, numeric ? { setValueAs: (value: string) => Number(value) } : undefined)}
        aria-invalid={error ? true : undefined}
        className={selectClass}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** A list of short strings edited as one item per line. */
export function LinesField({
  name,
  label,
  hint,
  rows = 4,
}: {
  name: FormField;
  label: string;
  hint?: React.ReactNode;
  rows?: number;
}) {
  const id = useId();
  const { control } = useFormContext();
  const error = useFieldError(name);
  return (
    <Field label={label} hint={hint ?? "One per line."} error={error} htmlFor={id}>
      <Controller
        control={control}
        name={name}
        render={({ field }) => (
          <Textarea
            id={id}
            rows={rows}
            value={Array.isArray(field.value) ? (field.value as string[]).join("\n") : ""}
            onChange={(event) =>
              field.onChange(
                event.target.value
                  .split("\n")
                  .map((line) => line.trim())
                  .filter(Boolean),
              )
            }
            onBlur={field.onBlur}
            aria-invalid={error ? true : undefined}
            className="bg-card"
          />
        )}
      />
    </Field>
  );
}
