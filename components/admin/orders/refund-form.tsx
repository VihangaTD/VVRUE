"use client";

import { Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { refundOrderAction } from "@/lib/actions/admin-orders";
import {
  formatPrice,
  fromMinorUnits,
  getCurrencyExponent,
  toMinorUnits,
} from "@/lib/format/currency";

/**
 * Full or partial refund through the provider that took the payment (Stripe
 * or PayPal). The server re-checks the refundable amount; this only helps
 * the admin type a sensible number.
 */
export function RefundForm({
  orderId,
  refundable,
  currency,
  providerLabel,
}: {
  orderId: string;
  refundable: number;
  currency: string;
  providerLabel: string;
}) {
  const router = useRouter();
  const id = useId();
  const exponent = getCurrencyExponent(currency);
  const [amount, setAmount] = useState(fromMinorUnits(refundable, currency).toFixed(exponent));
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const parsed = Number(amount);
  const minor = Number.isFinite(parsed) && parsed > 0 ? toMinorUnits(parsed, currency) : 0;
  const invalid = minor <= 0 || minor > refundable;
  const full = minor === refundable;

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
        <div className="space-y-1.5">
          <label htmlFor={`${id}-amount`} className="text-sm font-medium">
            Amount ({currency})
          </label>
          <Input
            id={`${id}-amount`}
            inputMode="decimal"
            value={amount}
            onChange={(event) => {
              setAmount(event.target.value);
              setError(null);
            }}
            aria-invalid={invalid || undefined}
            aria-describedby={`${id}-hint`}
            className="bg-card font-mono tabular-nums"
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor={`${id}-reason`} className="text-sm font-medium">
            Reason <span className="font-normal text-muted-foreground">(optional)</span>
          </label>
          <Input
            id={`${id}-reason`}
            value={reason}
            maxLength={255}
            onChange={(event) => setReason(event.target.value)}
            placeholder="e.g. Returned item"
            className="bg-card"
          />
        </div>
      </div>
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">
        Up to {formatPrice(refundable, currency)} can be refunded.{" "}
        <button
          type="button"
          className="underline underline-offset-4"
          onClick={() => setAmount(fromMinorUnits(refundable, currency).toFixed(exponent))}
        >
          Refund everything
        </button>
      </p>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <ConfirmDialog
        trigger={
          <Button type="button" variant="outline" disabled={invalid}>
            <Undo2 aria-hidden="true" data-icon="inline-start" />
            {full ? "Refund in full" : "Refund"} {invalid ? "" : formatPrice(minor, currency)}
          </Button>
        }
        title={full ? "Refund the full amount?" : "Refund part of this payment?"}
        description={
          <>
            <p>
              {formatPrice(minor, currency)} goes back to the customer through {providerLabel}. This
              can&apos;t be undone.
            </p>
            <p>Restock returned items from fulfilment separately.</p>
          </>
        }
        confirmLabel="Refund"
        destructive
        onConfirm={async () => {
          const result = await refundOrderAction({
            orderId,
            amount: minor,
            reason: reason.trim() || undefined,
          });
          if (!result.ok) {
            setError(result.error);
            toast.error(result.error);
            return;
          }
          toast.success(
            result.data.status === "SUCCEEDED"
              ? `Refunded ${formatPrice(result.data.amount, currency)}`
              : `Refund of ${formatPrice(result.data.amount, currency)} is ${result.data.status.toLowerCase()}`,
          );
          setReason("");
          router.refresh();
        }}
      />
    </div>
  );
}
