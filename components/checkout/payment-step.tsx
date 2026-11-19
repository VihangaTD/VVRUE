"use client";

import {
  CheckoutElementsProvider,
  PaymentElement,
  useCheckoutElements,
} from "@stripe/react-stripe-js/checkout";
import { loadStripe, type Stripe } from "@stripe/stripe-js";
import { AnimatePresence, m } from "motion/react";
import { CircleAlert, Loader2, Lock } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useSyncExternalStore } from "react";

import {
  PaymentMethodSelector,
  type PaymentProvider,
} from "@/components/checkout/payment-method-selector";
import { BRAND } from "@/lib/brand";
import { PayPalPayment } from "@/components/checkout/paypal-payment";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { startStripePaymentAction, type CheckoutOrder } from "@/lib/actions/checkout";
import { formatPrice } from "@/lib/format/currency";
import { VV_STRIPE_APPEARANCE, VV_STRIPE_FONTS } from "@/lib/payments/appearance";
import { cn } from "@/lib/utils";

type Provider = PaymentProvider;

function Notice({
  tone = "error",
  children,
}: {
  tone?: "error" | "info";
  children: React.ReactNode;
}) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "flex gap-2 border px-4 py-3 text-sm",
        tone === "error"
          ? "border-destructive/40 bg-destructive/5 text-destructive"
          : "border-border bg-card text-foreground",
      )}
    >
      <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

// -----------------------------------------------------------------------------
// Hold countdown
// -----------------------------------------------------------------------------

function subscribeToSeconds(onTick: () => void) {
  const timer = window.setInterval(onTick, 1000);
  return () => window.clearInterval(timer);
}

function useSecondsLeft(expiresAt: string | null) {
  const deadline = expiresAt ? new Date(expiresAt).getTime() : null;
  return useSyncExternalStore(
    subscribeToSeconds,
    () => (deadline === null ? null : Math.max(0, Math.floor((deadline - Date.now()) / 1000))),
    () => null,
  );
}

// -----------------------------------------------------------------------------
// Stripe: Checkout Session + Payment Element
// -----------------------------------------------------------------------------

let stripeLoader: { key: string; promise: Promise<Stripe | null> } | null = null;

/** Loads Stripe.js once per page (it comes from js.stripe.com, as Stripe requires). */
function getStripe(key: string) {
  if (!stripeLoader || stripeLoader.key !== key) {
    stripeLoader = { key, promise: loadStripe(key) };
  }
  return stripeLoader.promise;
}

function StripePayForm({
  returnUrl,
  amount,
  onPaid,
}: {
  returnUrl: string;
  amount: string;
  onPaid: (url: string) => void;
}) {
  const checkout = useCheckoutElements();
  const [error, setError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [ready, setReady] = useState(false);

  if (checkout.type === "error") {
    return <Notice>Card payment couldn&apos;t load: {checkout.error.message}</Notice>;
  }

  const pay = async () => {
    if (checkout.type !== "success") return;
    setError(null);
    setPaying(true);
    const absolute = new URL(returnUrl, window.location.origin).toString();
    // Cards (incl. 3-D Secure) complete on this page; redirect methods come back to the order page.
    const result = await checkout.checkout.confirm({
      returnUrl: absolute,
      redirect: "if_required",
    });
    if (result.type === "error") {
      setError(result.error.message);
      setPaying(false);
      return;
    }
    onPaid(returnUrl);
  };

  return (
    <div className="space-y-4">
      {checkout.type === "loading" || !ready ? (
        <div aria-hidden="true" className="space-y-3">
          <Skeleton className="h-11" />
          <div className="grid grid-cols-2 gap-3">
            <Skeleton className="h-11" />
            <Skeleton className="h-11" />
          </div>
        </div>
      ) : null}
      {checkout.type === "success" ? (
        <div className={cn(!ready && "sr-only")}>
          <PaymentElement
            onReady={() => setReady(true)}
            options={{
              layout: { type: "accordion", defaultCollapsed: false, radios: "if_multiple" },
            }}
          />
        </div>
      ) : null}
      {error ? <Notice>{error}</Notice> : null}
      <Button
        type="button"
        size="lg"
        className="h-14 w-full text-sm"
        disabled={checkout.type !== "success" || !ready || paying}
        onClick={() => void pay()}
      >
        {paying ? (
          <Loader2 aria-hidden="true" className="animate-spin" />
        ) : (
          <Lock aria-hidden="true" data-icon="inline-start" />
        )}
        {paying ? "Confirming payment…" : `Pay ${amount}`}
      </Button>
    </div>
  );
}

function StripePayment({
  order,
  publishableKey,
  onPaid,
}: {
  order: CheckoutOrder;
  publishableKey: string;
  onPaid: (url: string) => void;
}) {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "ready"; stripe: Stripe; clientSecret: string; returnUrl: string }
  >({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      getStripe(publishableKey).catch(() => null),
      startStripePaymentAction(order.token),
    ])
      .then(([stripe, session]) => {
        if (cancelled) return;
        if (!session.ok) return setState({ status: "error", message: session.error });
        if (!stripe) {
          stripeLoader = null;
          return setState({
            status: "error",
            message:
              "Card payments couldn't load. Check your connection or ad blocker, then try again.",
          });
        }
        setState({
          status: "ready",
          stripe,
          clientSecret: session.clientSecret,
          returnUrl: session.returnUrl,
        });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "error", message: "Card payment couldn't start." });
      });
    return () => {
      cancelled = true;
    };
  }, [order.token, publishableKey, attempt]);

  if (state.status === "error") {
    return (
      <div className="space-y-3">
        <Notice>{state.message}</Notice>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setState({ status: "loading" });
            setAttempt((value) => value + 1);
          }}
        >
          Try again
        </Button>
      </div>
    );
  }
  if (state.status === "loading") {
    return (
      <div aria-busy="true" aria-label="Loading card payment" className="space-y-3">
        <Skeleton className="h-11" />
        <Skeleton className="h-11" />
        <Skeleton className="h-14" />
      </div>
    );
  }
  return (
    <CheckoutElementsProvider
      stripe={state.stripe}
      options={{
        clientSecret: state.clientSecret,
        elementsOptions: {
          appearance: VV_STRIPE_APPEARANCE,
          fonts: VV_STRIPE_FONTS,
          loader: "never",
        },
      }}
    >
      <StripePayForm
        returnUrl={state.returnUrl}
        amount={formatPrice(order.total, order.currency)}
        onPaid={onPaid}
      />
    </CheckoutElementsProvider>
  );
}

// -----------------------------------------------------------------------------
// Payment step
// -----------------------------------------------------------------------------

/**
 * Final checkout step, still on /checkout: choose card or PayPal and pay.
 * Card fields are Stripe's Payment Element (an iframe from Stripe), so no
 * card data ever passes through VVRUE; PayPal is approved in PayPal's own
 * window and captured by VVRUE's server.
 */
export function PaymentStep({
  order,
  providers,
  stripePublishableKey,
  paypalClientId,
  paypalEnvironment,
  initialNotice = null,
  onEdit,
  onExpired,
}: {
  order: CheckoutOrder;
  providers: Provider[];
  stripePublishableKey: string | null;
  paypalClientId: string | null;
  paypalEnvironment: "sandbox" | "production";
  /** Shown once on arrival, e.g. after cancelling a PayPal redirect. */
  initialNotice?: string | null;
  onEdit: () => void;
  onExpired: () => void;
}) {
  const router = useRouter();
  const groupId = useId();
  const usable = providers.filter((provider) =>
    provider === "STRIPE" ? Boolean(stripePublishableKey) : Boolean(paypalClientId),
  );
  const [provider, setProvider] = useState<Provider | null>(
    initialNotice && usable.includes("PAYPAL") ? "PAYPAL" : (usable[0] ?? null),
  );
  const [leaving, setLeaving] = useState(false);
  const secondsLeft = useSecondsLeft(order.expiresAt);
  const expired = secondsLeft === 0;

  const onPaid = (url: string) => {
    setLeaving(true);
    router.push(url);
  };

  if (leaving) {
    return (
      <p role="status" className="flex items-center gap-2 py-8 text-sm">
        <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
        Payment confirmed. Opening your order…
      </p>
    );
  }

  if (expired) {
    return (
      <div className="space-y-4">
        <Notice>
          Your hold ended and the items went back on sale. Nothing was charged. Check your bag and
          start checkout again.
        </Notice>
        <Button type="button" size="lg" onClick={onExpired}>
          Start again
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6" data-order-token={order.token}>
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <p>
          Items reserved for{" "}
          <span className="font-mono tabular-nums" role="timer" aria-live="off">
            {secondsLeft === null
              ? "--:--"
              : `${String(Math.floor(secondsLeft / 60)).padStart(2, "0")}:${String(secondsLeft % 60).padStart(2, "0")}`}
          </span>
        </p>
        <button
          type="button"
          onClick={onEdit}
          className="eyebrow min-h-11 underline-offset-4 hover:underline"
        >
          Edit details
        </button>
      </div>

      {usable.length === 0 ? (
        <Notice>Payments aren&apos;t available right now. Nothing was charged.</Notice>
      ) : (
        <>
          {initialNotice ? <Notice tone="info">{initialNotice}</Notice> : null}
          {usable.length > 1 ? (
            <PaymentMethodSelector
              methods={usable}
              value={provider}
              onChange={setProvider}
              describedBy={`${groupId}-hint`}
            />
          ) : null}

          <AnimatePresence mode="wait" initial={false}>
            <m.div
              key={provider}
              data-provider={provider}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.22 }}
              className="border border-border bg-background p-4 sm:p-5"
            >
              {provider === "STRIPE" && stripePublishableKey ? (
                <StripePayment
                  order={order}
                  publishableKey={stripePublishableKey}
                  onPaid={onPaid}
                />
              ) : null}
              {provider === "PAYPAL" && paypalClientId ? (
                <PayPalPayment
                  order={order}
                  clientId={paypalClientId}
                  environment={paypalEnvironment}
                  onPaid={onPaid}
                  onUnavailable={() => {
                    if (usable.includes("STRIPE")) setProvider("STRIPE");
                  }}
                />
              ) : null}
            </m.div>
          </AnimatePresence>
        </>
      )}

      <p id={`${groupId}-hint`} className="flex items-start gap-2 text-xs text-muted-foreground">
        <Lock aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
        {provider === "PAYPAL"
          ? `You'll approve the payment in a PayPal window; ${BRAND.name} never sees your PayPal login.`
          : `Card details go straight to Stripe in a secure field. They never touch ${BRAND.name}'s servers.`}
      </p>
    </div>
  );
}
