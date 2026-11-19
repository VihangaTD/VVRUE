"use client";

import { Loader2, Tag, X } from "lucide-react";
import { useId, useState } from "react";

import { MediaImage } from "@/components/shared/media-image";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { CartSnapshot } from "@/lib/cart/snapshot";
import { formatPrice } from "@/lib/format/currency";
import { useCart } from "@/lib/stores/cart-store";
import { cn } from "@/lib/utils";

/**
 * Order summary building blocks shared by /cart and /checkout. They only
 * display amounts from a server-computed CartSnapshot.
 */

const ISSUE_COPY = {
  UNAVAILABLE: "No longer available",
  INSUFFICIENT_STOCK: "Not enough stock",
  CURRENCY_MISMATCH: "Unavailable in this currency",
} as const;

export function SummaryLines({ summary }: { summary: CartSnapshot }) {
  return (
    <ul className="space-y-4" aria-label="Items">
      {summary.lines.map((line) => (
        <li key={line.id} className="flex gap-3">
          <div className="relative aspect-[4/5] w-16 shrink-0 bg-muted">
            {line.imageUrl ? (
              <MediaImage src={line.imageUrl} alt="" fill sizes="64px" className="object-cover" />
            ) : null}
            <span className="absolute -top-2 -right-2 grid size-5 place-items-center rounded-full bg-foreground font-mono text-[0.75rem] text-background">
              <span className="sr-only">Quantity </span>
              {line.quantity}
            </span>
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-medium">{line.name}</p>
            <p className="text-xs text-muted-foreground">{line.variantTitle}</p>
            {line.issue ? (
              <p className="text-xs text-destructive">{ISSUE_COPY[line.issue]}</p>
            ) : null}
          </div>
          <div className="text-right">
            <p className="font-mono text-sm">{formatPrice(line.lineTotal, summary.currency)}</p>
            {line.codeDiscount > 0 ? (
              <p className="font-mono text-[0.8125rem] text-highlight">
                −{formatPrice(line.codeDiscount, summary.currency)}
              </p>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

function Row({
  label,
  value,
  className,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-baseline justify-between gap-4", className)}>
      <dt>{label}</dt>
      <dd className="font-mono">{value}</dd>
    </div>
  );
}

export function SummaryTotals({
  summary,
  pending = false,
  mode,
}: {
  summary: CartSnapshot;
  pending?: boolean;
  /** Cart shows estimates; checkout shows the amounts for the entered address. */
  mode: "cart" | "checkout";
}) {
  const { currency } = summary;
  const method = summary.shippingMethods.find((item) => item.code === summary.shippingMethodCode);
  const taxLabel = summary.taxIsEstimate
    ? `Estimated ${summary.taxLabel.charAt(0).toLowerCase()}${summary.taxLabel.slice(1)}`
    : summary.taxLabel;

  return (
    <div
      className={cn("transition-opacity duration-200", pending && "opacity-60")}
      aria-busy={pending || undefined}
    >
      <dl className="space-y-2 text-sm">
        <Row label="Subtotal" value={formatPrice(summary.subtotal, currency)} />
        {summary.discountTotal > 0 ? (
          <Row
            className="text-highlight"
            label={
              <span className="inline-flex items-center gap-1.5">
                <Tag aria-hidden="true" className="size-3.5" />
                Discount
                {summary.discount?.status === "applied" ? ` (${summary.discount.code})` : ""}
              </span>
            }
            value={`−${formatPrice(summary.discountTotal, currency)}`}
          />
        ) : null}
        <Row
          label={
            mode === "cart"
              ? `Shipping${method ? ` (${method.name})` : ""}`
              : `Shipping${method ? ` · ${method.name}` : ""}`
          }
          value={
            !method
              ? mode === "cart"
                ? "At checkout"
                : "—"
              : summary.shippingTotal === 0
                ? "Free"
                : formatPrice(summary.shippingTotal, currency)
          }
        />
        {summary.taxTotal > 0 || !summary.taxIsEstimate ? (
          <Row label={taxLabel} value={formatPrice(summary.taxTotal, currency)} />
        ) : null}
      </dl>
      <div className="mt-4 flex items-baseline justify-between border-t border-border pt-4">
        <span className="eyebrow">{mode === "cart" ? "Estimated total" : "Total"}</span>
        <span className="font-mono text-lg" aria-live="polite">
          <span className="mr-1.5 text-xs text-muted-foreground">{currency}</span>
          {formatPrice(summary.total, currency)}
        </span>
      </div>
      {mode === "cart" ? (
        <p className="mt-2 text-xs text-muted-foreground">
          {summary.taxIsEstimate
            ? "Shipping and tax are confirmed at checkout from your address."
            : "Shipping is confirmed at checkout from your address."}
        </p>
      ) : null}
    </div>
  );
}

export function FreeShippingProgress({ summary }: { summary: CartSnapshot }) {
  const { freeShippingRemaining: remaining, freeShippingThreshold: threshold } = summary;
  if (remaining === null || threshold === null || summary.lines.length === 0) return null;
  const progress = Math.min(100, Math.round(((threshold - remaining) / threshold) * 100));
  return (
    <div>
      <p className="text-xs" aria-live="polite">
        {remaining === 0
          ? "You've unlocked free standard shipping."
          : `${formatPrice(remaining, summary.currency)} away from free standard shipping.`}
      </p>
      <div
        className="mt-2 h-1 overflow-hidden bg-muted"
        role="progressbar"
        aria-label="Progress to free shipping"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress}
      >
        <div
          className="h-full origin-left bg-highlight transition-transform duration-700 ease-out-expo"
          style={{ transform: `scaleX(${progress / 100})` }}
        />
      </div>
    </div>
  );
}

/**
 * Discount code entry. The code is validated and stored on the server cart;
 * `onChange` lets the caller re-fetch a destination-specific quote.
 */
export function DiscountForm({
  summary,
  onChange,
}: {
  summary: CartSnapshot;
  onChange?: () => void;
}) {
  const id = useId();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const pending = useCart((state) => state.discountPending);
  const applyDiscount = useCart((state) => state.applyDiscount);
  const removeDiscount = useCart((state) => state.removeDiscount);
  const discount = summary.discount;

  if (discount) {
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-3 border border-dashed border-border px-3 py-2">
          <span className="inline-flex items-center gap-2 font-mono text-xs">
            <Tag aria-hidden="true" className="size-3.5" />
            {discount.code}
          </span>
          <button
            type="button"
            className="inline-flex min-h-9 items-center gap-1 text-xs underline-offset-4 hover:underline disabled:opacity-50"
            onClick={async () => {
              await removeDiscount();
              onChange?.();
            }}
            disabled={pending}
            aria-label={`Remove discount code ${discount.code}`}
          >
            <X aria-hidden="true" className="size-3.5" /> Remove
          </button>
        </div>
        {discount.status === "rejected" ? (
          <p className="text-xs text-destructive" role="status">
            {discount.message}
          </p>
        ) : (
          <>
            {discount.freeShipping ? (
              <p className="text-xs text-muted-foreground">Free standard shipping applied.</p>
            ) : null}
            {discount.firstOrderPending ? (
              <p className="text-xs text-muted-foreground">
                For first orders: we confirm this with your email when you place the order.
              </p>
            ) : null}
          </>
        )}
      </div>
    );
  }

  return (
    <form
      className="space-y-1.5"
      onSubmit={async (event) => {
        event.preventDefault();
        setError(null);
        const result = await applyDiscount(code);
        if (result.ok) {
          setCode("");
          onChange?.();
        } else {
          setError(result.error);
        }
      }}
    >
      <label htmlFor={`${id}-code`} className="eyebrow">
        Discount code
      </label>
      <div className="flex gap-2">
        <Input
          id={`${id}-code`}
          value={code}
          onChange={(event) => setCode(event.target.value)}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={40}
          className="uppercase placeholder:normal-case"
          placeholder="Enter code"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
        />
        <Button
          type="submit"
          variant="outline"
          className="h-11 shrink-0 md:h-10"
          disabled={pending || !code.trim()}
        >
          {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          Apply
        </Button>
      </div>
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </form>
  );
}
