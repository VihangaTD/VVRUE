"use client";

import { AnimatePresence, m } from "motion/react";
import { ArrowRight, Loader2, Lock, Minus, Plus, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";

import { EASE_OUT_EXPO } from "@/components/animations/easing";
import { DiscountForm, FreeShippingProgress, SummaryTotals } from "@/components/checkout/summary";
import { EmptyState } from "@/components/shared/empty-state";
import { MediaImage } from "@/components/shared/media-image";
import { Price } from "@/components/shared/price";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { CartSnapshotLine } from "@/lib/cart/snapshot";
import { formatPrice } from "@/lib/format/currency";
import { pluralize } from "@/lib/format/text";
import { useCart } from "@/lib/stores/cart-store";
import { cn } from "@/lib/utils";

const ISSUE_COPY: Record<NonNullable<CartSnapshotLine["issue"]>, string> = {
  UNAVAILABLE: "This item is no longer available. Remove it to check out.",
  INSUFFICIENT_STOCK: "Only a few left: lower the quantity to check out.",
  CURRENCY_MISMATCH: "This item can't be bought in this currency.",
};

function CartLine({ line, currency }: { line: CartSnapshotLine; currency: string }) {
  const pending = useCart((state) => state.pendingVariantId === line.variantId);
  const setQuantity = useCart((state) => state.setQuantity);
  const remove = useCart((state) => state.remove);
  const unavailable = line.issue === "UNAVAILABLE";

  return (
    <m.li
      className={cn("flex gap-4 py-6 transition-opacity sm:gap-6", pending && "opacity-60")}
      initial={false}
      exit={{ opacity: 0, x: -16 }}
      transition={{ duration: 0.25, ease: EASE_OUT_EXPO }}
      aria-busy={pending || undefined}
    >
      <Link
        href={line.href}
        className="relative aspect-[4/5] w-24 shrink-0 overflow-hidden bg-muted sm:w-32"
        tabIndex={-1}
        aria-hidden="true"
      >
        {line.imageUrl ? (
          <MediaImage
            src={line.imageUrl}
            alt=""
            fill
            sizes="(min-width: 640px) 128px, 96px"
            className={cn("object-cover", unavailable && "grayscale")}
          />
        ) : null}
      </Link>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Link
              href={line.href}
              className="text-base font-medium hover:text-highlight sm:text-[1.0625rem]"
            >
              {line.name}
            </Link>
            <p className="text-xs text-muted-foreground">{line.variantTitle}</p>
            <p className="font-mono text-[0.8125rem] text-muted-foreground">SKU {line.sku}</p>
          </div>
          <Price
            amount={line.lineTotal}
            compareAtAmount={line.compareAtPrice ? line.compareAtPrice * line.quantity : null}
            currency={currency}
            className="shrink-0 text-sm sm:text-base"
          />
        </div>
        {line.quantity > 1 ? (
          <p className="text-xs text-muted-foreground">
            {formatPrice(line.unitPrice, currency)} each
          </p>
        ) : null}
        {line.codeDiscount > 0 ? (
          <p className="text-xs text-highlight">
            −{formatPrice(line.codeDiscount, currency)} with your code
          </p>
        ) : null}
        {line.issue ? (
          <p className="text-xs text-destructive" role="status">
            {ISSUE_COPY[line.issue]}
          </p>
        ) : null}
        <div className="mt-auto flex items-center justify-between gap-3 pt-3">
          {unavailable ? (
            <span />
          ) : (
            <div
              className="flex h-11 items-center border border-input"
              role="group"
              aria-label={`Quantity for ${line.name}, ${line.variantTitle}`}
            >
              <button
                type="button"
                className="grid h-full w-11 place-items-center disabled:opacity-35"
                onClick={() => void setQuantity(line.variantId, line.quantity - 1)}
                disabled={pending || line.quantity <= 1}
                aria-label="Decrease quantity"
              >
                <Minus aria-hidden="true" className="size-3.5" />
              </button>
              <span className="grid w-9 place-items-center font-mono text-sm" aria-live="polite">
                {pending ? (
                  <Loader2 aria-label="Updating" className="size-3.5 animate-spin" />
                ) : (
                  line.quantity
                )}
              </span>
              <button
                type="button"
                className="grid h-full w-11 place-items-center disabled:opacity-35"
                onClick={() => void setQuantity(line.variantId, line.quantity + 1)}
                disabled={pending || line.quantity >= line.maxQuantity}
                aria-label="Increase quantity"
              >
                <Plus aria-hidden="true" className="size-3.5" />
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => void remove(line.variantId)}
            disabled={pending}
            className="eyebrow min-h-11 px-1 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            aria-label={`Remove ${line.name}, ${line.variantTitle}`}
          >
            Remove
          </button>
        </div>
      </div>
    </m.li>
  );
}

function CartSkeleton() {
  return (
    <div
      className="grid grid-cols-1 gap-10 lg:grid-cols-[1fr_24rem]"
      aria-busy="true"
      aria-label="Loading your bag"
    >
      <div className="space-y-6">
        {[0, 1].map((key) => (
          <div key={key} className="flex gap-4">
            <Skeleton className="aspect-[4/5] w-24 sm:w-32" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          </div>
        ))}
      </div>
      <Skeleton className="h-72" />
    </div>
  );
}

/** Full bag page. Mirrors the server cart; every amount comes from the server quote. */
export function CartPage() {
  const snapshot = useCart((state) => state.snapshot);
  const refresh = useCart((state) => state.refresh);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!snapshot) return <CartSkeleton />;

  if (snapshot.lines.length === 0) {
    return (
      <EmptyState
        tone="editorial"
        icon={ShoppingBag}
        title="Your bag is empty"
        description="Nothing in here yet. Heavyweight pieces are waiting."
        action={
          <Button asChild size="lg">
            <Link href="/shop">
              Shop all
              <ArrowRight data-icon="inline-end" aria-hidden="true" />
            </Link>
          </Button>
        }
      />
    );
  }

  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-[1fr_24rem] lg:gap-14">
      <section aria-labelledby="bag-items-title">
        <h2 id="bag-items-title" className="sr-only">
          Items
        </h2>
        <ul className="divide-y divide-border border-y border-border">
          <AnimatePresence initial={false}>
            {snapshot.lines.map((line) => (
              <CartLine key={line.id} line={line} currency={snapshot.currency} />
            ))}
          </AnimatePresence>
        </ul>
        <Link
          href="/shop"
          className="eyebrow mt-6 inline-flex min-h-11 items-center underline-offset-4 hover:underline"
        >
          Continue shopping
        </Link>
      </section>

      <aside aria-labelledby="bag-summary-title" className="lg:sticky lg:top-28 lg:self-start">
        <div className="space-y-6 bg-card p-5 sm:p-6">
          <h2 id="bag-summary-title" className="display text-3xl">
            Summary
          </h2>
          <FreeShippingProgress summary={snapshot} />
          <DiscountForm summary={snapshot} />
          <SummaryTotals summary={snapshot} mode="cart" />
          {snapshot.isPurchasable ? (
            <Button asChild size="lg" className="w-full">
              <Link href="/checkout">
                <Lock aria-hidden="true" data-icon="inline-start" />
                Checkout · {pluralize(snapshot.itemCount, "item")}
              </Link>
            </Button>
          ) : (
            <div className="space-y-2">
              <Button size="lg" className="w-full" disabled aria-describedby="bag-blocked">
                Checkout
              </Button>
              <p id="bag-blocked" className="text-center text-xs text-destructive">
                Update the items marked above to continue.
              </p>
            </div>
          )}
          <p className="text-center text-xs text-muted-foreground">
            Guest checkout. No account needed.
          </p>
        </div>
      </aside>
    </div>
  );
}
