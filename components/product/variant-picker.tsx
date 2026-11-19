"use client";

import { Minus, Plus } from "lucide-react";

import type { ColorOption, SizeOption } from "@/lib/catalog/variants";
import { cn } from "@/lib/utils";

/**
 * Colour and size selectors built on native radio inputs, so arrow-key
 * navigation, form semantics, and screen-reader announcements come for free.
 */

export function ColorPicker({
  name,
  options,
  value,
  onChange,
}: {
  name: string;
  options: ColorOption[];
  value: string;
  onChange: (slug: string) => void;
}) {
  const selected = options.find((option) => option.slug === value);
  return (
    <fieldset>
      <legend className="eyebrow mb-3 flex gap-2">
        Colour
        <span className="tracking-normal text-muted-foreground normal-case" aria-hidden="true">
          {selected?.name}
          {selected && !selected.inStock ? " · Sold out" : ""}
        </span>
      </legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label
            key={option.slug}
            className="group/swatch relative grid size-11 cursor-pointer place-items-center"
            title={option.inStock ? option.name : `${option.name} (sold out)`}
          >
            <input
              type="radio"
              name={name}
              value={option.slug}
              checked={option.slug === value}
              onChange={() => onChange(option.slug)}
              className="peer absolute inset-0 z-10 m-0 cursor-pointer appearance-none rounded-full opacity-0"
              aria-label={option.inStock ? option.name : `${option.name}, sold out`}
            />
            <span
              aria-hidden="true"
              className="absolute inset-0 rounded-full border border-transparent transition-colors duration-200 group-hover/swatch:border-foreground/40 peer-checked:border-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring"
            />
            <span
              aria-hidden="true"
              className={cn(
                "relative size-8 rounded-full border border-foreground/15 transition-transform duration-200 group-active/swatch:scale-90",
                !option.inStock && "opacity-50",
              )}
              style={{ backgroundColor: option.hex ?? undefined }}
            >
              {!option.inStock ? (
                <span className="absolute top-1/2 left-1/2 h-px w-9 -translate-x-1/2 -translate-y-1/2 -rotate-45 bg-foreground/70" />
              ) : null}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function SizePicker({
  name,
  options,
  value,
  onChange,
  error,
  describedBy,
  groupRef,
}: {
  name: string;
  options: SizeOption[];
  value: string | null;
  onChange: (size: string) => void;
  error?: string | null;
  describedBy?: string;
  groupRef?: React.Ref<HTMLFieldSetElement>;
}) {
  const errorId = `${name}-error`;
  return (
    <fieldset
      ref={groupRef}
      tabIndex={-1}
      aria-invalid={error ? true : undefined}
      aria-describedby={
        [error ? errorId : null, describedBy].filter(Boolean).join(" ") || undefined
      }
      className="outline-none"
    >
      <legend className="eyebrow mb-3">Size</legend>
      {/* As many columns as fit at a comfortable tap size: a typical run of
          six sizes stays on one row from 375px up. */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(3.25rem,1fr))] gap-2">
        {options.map((option) => {
          const madeInColour = option.variant !== null;
          const disabled = !option.inStock;
          const status = !madeInColour
            ? "not available in this colour"
            : !option.inStock
              ? "sold out"
              : option.variant?.isLowStock
                ? "low stock"
                : null;
          return (
            <label
              key={option.size}
              className={cn(
                "relative grid h-12 place-items-center border font-mono text-xs transition-[background-color,color,border-color,transform] duration-200 select-none",
                "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring",
                disabled
                  ? "cursor-not-allowed border-border text-muted-foreground/60"
                  : "cursor-pointer border-input hover:border-foreground active:scale-[0.97] has-[:checked]:border-foreground has-[:checked]:bg-foreground has-[:checked]:text-background",
                error && !disabled && "border-destructive/60",
              )}
            >
              <input
                type="radio"
                name={name}
                value={option.size}
                checked={option.size === value}
                disabled={disabled}
                onChange={() => onChange(option.size)}
                className="absolute inset-0 m-0 cursor-pointer appearance-none opacity-0 disabled:cursor-not-allowed"
                aria-label={status ? `${option.size}, ${status}` : option.size}
              />
              <span aria-hidden="true" className={cn(disabled && "line-through decoration-1")}>
                {option.size}
              </span>
              {option.inStock && option.variant?.isLowStock ? (
                <span
                  aria-hidden="true"
                  className="absolute top-1 right-1 size-1.5 rounded-full bg-highlight"
                />
              ) : null}
            </label>
          );
        })}
      </div>
      {error ? (
        <p id={errorId} role="alert" className="mt-2 text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

export function QuantityStepper({
  value,
  max,
  onChange,
  disabled,
}: {
  value: number;
  max: number;
  onChange: (value: number) => void;
  disabled?: boolean;
}) {
  return (
    <div
      className="flex h-12 shrink-0 items-center border border-input"
      role="group"
      aria-label="Quantity"
    >
      <button
        type="button"
        className="grid h-full w-11 place-items-center transition-opacity disabled:opacity-35"
        onClick={() => onChange(value - 1)}
        disabled={disabled || value <= 1}
        aria-label="Decrease quantity"
      >
        <Minus aria-hidden="true" className="size-3.5" />
      </button>
      <output
        className="w-8 text-center font-mono text-sm"
        aria-live="polite"
        aria-label={`Quantity ${value}`}
      >
        {value}
      </output>
      <button
        type="button"
        className="grid h-full w-11 place-items-center transition-opacity disabled:opacity-35"
        onClick={() => onChange(value + 1)}
        disabled={disabled || value >= max}
        aria-label="Increase quantity"
      >
        <Plus aria-hidden="true" className="size-3.5" />
      </button>
    </div>
  );
}
