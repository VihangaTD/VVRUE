"use client";

import { CreditCard, Wallet } from "lucide-react";
import { useId } from "react";

import { cn } from "@/lib/utils";

export type PaymentProvider = "STRIPE" | "PAYPAL";

const METHODS: Record<
  PaymentProvider,
  { title: string; description: string; icon: typeof CreditCard }
> = {
  STRIPE: {
    title: "Credit / Debit Card",
    description: "Visa, Mastercard, Amex, Apple Pay, Google Pay",
    icon: CreditCard,
  },
  PAYPAL: {
    title: "PayPal",
    description: "Approve with your PayPal account",
    icon: Wallet,
  },
};

/**
 * The VVRUE payment method picker: native radios (keyboard and screen-reader
 * friendly) dressed as two quiet cards. Selection is shown with border,
 * fill and a filled dot, never colour alone.
 */
export function PaymentMethodSelector({
  methods,
  value,
  onChange,
  describedBy,
}: {
  methods: PaymentProvider[];
  value: PaymentProvider | null;
  onChange: (value: PaymentProvider) => void;
  describedBy?: string;
}) {
  const name = useId();
  return (
    <fieldset className="grid gap-2 sm:grid-cols-2" aria-describedby={describedBy}>
      <legend className="eyebrow mb-3 text-muted-foreground">Payment method</legend>
      {methods.map((method) => {
        const copy = METHODS[method];
        const Icon = copy.icon;
        const checked = value === method;
        return (
          <label
            key={method}
            data-method={method}
            className={cn(
              "group relative flex min-h-[4.5rem] cursor-pointer items-center gap-3 border px-4 py-3",
              "transition-[border-color,background-color,box-shadow] duration-300 ease-out-expo motion-reduce:transition-none",
              "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring",
              checked
                ? "border-foreground bg-card shadow-[inset_0_0_0_1px_var(--foreground)]"
                : "border-input bg-background hover:border-foreground/50",
            )}
          >
            <input
              type="radio"
              name={name}
              value={method}
              checked={checked}
              onChange={() => onChange(method)}
              // Invisible but covering the whole card: any click or tap lands on the real radio.
              className="absolute inset-0 z-10 m-0 cursor-pointer appearance-none opacity-0"
            />
            <span
              aria-hidden="true"
              className={cn(
                "grid size-4 shrink-0 place-items-center rounded-full border transition-colors duration-300 motion-reduce:transition-none",
                checked ? "border-foreground" : "border-muted-foreground",
              )}
            >
              <span
                className={cn(
                  "size-2 rounded-full bg-foreground transition-transform duration-300 ease-out-expo motion-reduce:transition-none",
                  checked ? "scale-100" : "scale-0",
                )}
              />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{copy.title}</span>
              <span className="block text-xs text-muted-foreground">{copy.description}</span>
            </span>
            <Icon
              aria-hidden="true"
              className={cn(
                "size-5 shrink-0 transition-colors duration-300 motion-reduce:transition-none",
                checked ? "text-foreground" : "text-muted-foreground",
              )}
            />
          </label>
        );
      })}
    </fieldset>
  );
}
