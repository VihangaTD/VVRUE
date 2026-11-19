import { ShoppingBag } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { CheckoutForm } from "@/components/checkout/checkout-form";
import { Container } from "@/components/shared/container";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { readCartToken } from "@/lib/cart/cookie";
import { getCartSnapshot } from "@/lib/cart/snapshot";
import { getCheckoutConfig, getResumableCheckout } from "@/lib/storefront/checkout";

export const metadata: Metadata = {
  title: "Checkout",
  robots: { index: false, follow: false },
};

function CheckoutSkeleton() {
  return (
    <div
      className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-16"
      aria-busy="true"
      aria-label="Loading checkout"
    >
      <div className="space-y-4">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-11" />
        <Skeleton className="h-11" />
        <Skeleton className="mt-8 h-8 w-40" />
        <Skeleton className="h-11" />
        <div className="grid grid-cols-2 gap-3">
          <Skeleton className="h-11" />
          <Skeleton className="h-11" />
        </div>
      </div>
      <Skeleton className="hidden h-96 lg:block" />
    </div>
  );
}

async function CheckoutContent({ searchParams }: { searchParams: Promise<SearchParams> }) {
  // Per-request (bag, holds that expire): never prerendered.
  await connection();
  const [token, params] = await Promise.all([readCartToken(), searchParams]);
  const [summary, config, resume] = await Promise.all([
    getCartSnapshot(token),
    getCheckoutConfig(),
    getResumableCheckout(token),
  ]);

  if (summary.lines.length === 0) {
    return (
      <EmptyState
        tone="editorial"
        icon={ShoppingBag}
        title="Your bag is empty"
        description="Add something to your bag to check out."
        action={
          <Button asChild size="lg">
            <Link href="/shop">Shop all</Link>
          </Button>
        }
      />
    );
  }
  return (
    <CheckoutForm
      initialSummary={summary}
      config={config}
      resume={resume}
      // PayPal's redirect fallback comes back here when the buyer cancels.
      paypalCancelled={params.paypal === "cancelled"}
    />
  );
}

type SearchParams = Record<string, string | string[] | undefined>;

export default function CheckoutPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return (
    <Container className="max-w-6xl py-6 sm:py-10">
      <h1 className="sr-only">Checkout</h1>
      <Suspense fallback={<CheckoutSkeleton />}>
        <CheckoutContent searchParams={searchParams} />
      </Suspense>
    </Container>
  );
}
