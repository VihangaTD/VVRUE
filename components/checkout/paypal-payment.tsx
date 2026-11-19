"use client";

import {
  PayPalOneTimePaymentButton,
  PayPalProvider,
  useEligibleMethods,
  usePayPal,
} from "@paypal/react-paypal-js/sdk-v6";
import { CircleAlert, Loader2 } from "lucide-react";
import { useState } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import type { CheckoutOrder } from "@/lib/actions/checkout";
import { cn } from "@/lib/utils";

type Message = { tone: "error" | "info"; text: string };

function Notice({ message }: { message: Message }) {
  return (
    <p
      role={message.tone === "error" ? "alert" : "status"}
      className={cn(
        "flex gap-2 border px-4 py-3 text-sm",
        message.tone === "error"
          ? "border-destructive/40 bg-destructive/5 text-destructive"
          : "border-border bg-card text-foreground",
      )}
    >
      <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>{message.text}</span>
    </p>
  );
}

async function post(path: string, body: unknown) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: response.ok, status: response.status, data };
}

function PayPalPanel({
  order,
  onPaid,
  onUnavailable,
}: {
  order: CheckoutOrder;
  onPaid: (url: string) => void;
  onUnavailable: () => void;
}) {
  const { loadingStatus, error } = usePayPal();
  const eligibility = useEligibleMethods({ payload: { currencyCode: order.currency } });
  const [message, setMessage] = useState<Message | null>(null);
  const [capturing, setCapturing] = useState(false);

  if (loadingStatus === "rejected" || error) {
    return (
      <Notice
        message={{
          tone: "error",
          text: "PayPal couldn't load. Check your connection or ad blocker, or pay by card.",
        }}
      />
    );
  }
  if (loadingStatus === "pending" || eligibility.isLoading) {
    return <Skeleton className="h-12" aria-label="Loading PayPal" />;
  }
  // PayPal decides eligibility (merchant account, buyer country, currency).
  if (
    eligibility.eligiblePaymentMethods &&
    !eligibility.eligiblePaymentMethods.isEligible("paypal")
  ) {
    return (
      <div className="space-y-3">
        <Notice
          message={{
            tone: "info",
            text: "PayPal isn't available for this order. Please pay by card.",
          }}
        />
        <button
          type="button"
          onClick={onUnavailable}
          className="eyebrow min-h-11 underline-offset-4 hover:underline"
        >
          Pay by card instead
        </button>
      </div>
    );
  }

  if (capturing) {
    return (
      <p role="status" className="flex items-center gap-2 py-3 text-sm">
        <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
        Confirming your PayPal payment…
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <PayPalOneTimePaymentButton
        // Popup where supported; the SDK falls back to a modal or a full redirect when needed.
        presentationMode="auto"
        createOrder={async () => {
          setMessage(null);
          const result = await post("/api/payments/paypal/create-order", {
            orderToken: order.token,
          });
          if (!result.ok || typeof result.data.orderId !== "string") {
            const text =
              typeof result.data.error === "string" ? result.data.error : "PayPal couldn't start.";
            setMessage({ tone: "error", text });
            throw new Error(text);
          }
          return { orderId: result.data.orderId };
        }}
        onApprove={async ({ orderId }) => {
          // Approval in PayPal isn't payment: the server verifies and captures it.
          setCapturing(true);
          const result = await post("/api/payments/paypal/capture-order", {
            orderToken: order.token,
            orderId,
          });
          if (result.ok && typeof result.data.redirectTo === "string") {
            onPaid(result.data.redirectTo);
            return;
          }
          setCapturing(false);
          setMessage({
            tone: result.data.retry ? "info" : "error",
            text:
              typeof result.data.error === "string"
                ? result.data.error
                : "We couldn't confirm your PayPal payment. Nothing was charged.",
          });
        }}
        onCancel={() =>
          setMessage({
            tone: "info",
            text: "PayPal was closed before paying. Nothing was charged.",
          })
        }
        onError={() =>
          setMessage({
            tone: "error",
            text: "PayPal ran into a problem. Nothing was charged. Try again or pay by card.",
          })
        }
      />
      {message ? <Notice message={message} /> : null}
    </div>
  );
}

/**
 * PayPal on the VVRUE checkout, with the PayPal JavaScript SDK v6. The buyer
 * approves in PayPal's own window (no PayPal credentials ever touch VVRUE); the
 * order is created and captured by VVRUE's server with database amounts.
 */
export function PayPalPayment({
  order,
  clientId,
  environment,
  onPaid,
  onUnavailable,
}: {
  order: CheckoutOrder;
  clientId: string;
  environment: "sandbox" | "production";
  onPaid: (url: string) => void;
  onUnavailable: () => void;
}) {
  return (
    <PayPalProvider
      clientId={clientId}
      environment={environment}
      components={["paypal-payments"]}
      pageType="checkout"
      locale="en-US"
    >
      <PayPalPanel order={order} onPaid={onPaid} onUnavailable={onUnavailable} />
    </PayPalProvider>
  );
}
