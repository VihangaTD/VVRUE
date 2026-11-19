"use client";

import { Ban, Check, PackageCheck, PackageOpen, Pencil, Truck, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  addOrderNoteAction,
  cancelOrderAction,
  createShipmentAction,
  markDeliveredAction,
  markPackedAction,
  markProcessingAction,
  markReturnedAction,
  markShippedAction,
  updateShipmentAction,
} from "@/lib/actions/admin-orders";
import { formatPrice } from "@/lib/format/currency";
import { CARRIERS, trackingUrlFor } from "@/lib/fulfillment/carriers";
import {
  ORDER_STAGE_META,
  type FulfillmentStatus,
  type OrderStage,
  type ShipmentStatus,
} from "@/lib/format/order-status";
import { cn } from "@/lib/utils";

type ActionResult =
  | { ok: true; data: unknown }
  | { ok: false; error: string; code: string; fieldErrors?: Record<string, string> };

/** Runs an action, reports the outcome, and refreshes the order. Returns false on failure. */
function useRunner() {
  const router = useRouter();
  return async (
    run: () => Promise<ActionResult>,
    success: string | ((data: unknown) => string),
  ) => {
    const result = await run();
    if (!result.ok) {
      toast.error(result.error);
      // Someone else changed the order: show them the latest.
      if (result.code === "CONFLICT") router.refresh();
      return result;
    }
    const data = result.data as { changed?: boolean } | null;
    if (data && data.changed === false) toast.info("Already done; nothing changed.");
    else toast.success(typeof success === "function" ? success(result.data) : success);
    router.refresh();
    return result;
  };
}

// -----------------------------------------------------------------------------
// Workflow stepper
// -----------------------------------------------------------------------------

const MAIN_PATH: OrderStage[] = [
  "PENDING_PAYMENT",
  "PAID",
  "PROCESSING",
  "PACKED",
  "SHIPPED",
  "DELIVERED",
];

function WorkflowSteps({ stage }: { stage: OrderStage }) {
  const terminal = stage === "CANCELLED" || stage === "RETURNED";
  const index = MAIN_PATH.indexOf(stage);
  return (
    <div className="space-y-2">
      <ol className="grid grid-cols-3 gap-1 sm:grid-cols-6" aria-label="Fulfilment progress">
        {MAIN_PATH.map((step, position) => {
          const done = !terminal && position < index;
          const current = !terminal && position === index;
          return (
            <li
              key={step}
              aria-current={current ? "step" : undefined}
              className={cn(
                "flex items-center gap-1.5 border-t-2 pt-2 text-xs",
                done && "border-foreground text-foreground",
                current && "border-foreground font-semibold text-foreground",
                !done && !current && "border-border text-muted-foreground",
              )}
            >
              {done ? <Check aria-hidden="true" className="size-3 shrink-0" /> : null}
              <span className="truncate">{ORDER_STAGE_META[step].label}</span>
              {done ? <span className="sr-only">(done)</span> : null}
            </li>
          );
        })}
      </ol>
      {terminal ? (
        <p className="text-sm font-medium text-destructive">{ORDER_STAGE_META[stage].label}</p>
      ) : null}
    </div>
  );
}

// -----------------------------------------------------------------------------
// Shipment form (create or edit)
// -----------------------------------------------------------------------------

export type OpenShipment = {
  id: string;
  status: ShipmentStatus;
  carrierCode: string | null;
  carrier: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
};

function ShipmentForm({
  orderId,
  shipment,
  onDone,
}: {
  orderId: string;
  shipment?: OpenShipment;
  onDone?: () => void;
}) {
  const id = useId();
  const run = useRunner();
  const [carrierCode, setCarrierCode] = useState(shipment?.carrierCode ?? "");
  const [carrierName, setCarrierName] = useState(
    shipment?.carrierCode === "other" ? (shipment.carrier ?? "") : "",
  );
  const [trackingNumber, setTrackingNumber] = useState(shipment?.trackingNumber ?? "");
  const [trackingUrl, setTrackingUrl] = useState(
    shipment?.trackingUrl &&
      shipment.trackingUrl !==
        trackingUrlFor(shipment.carrierCode ?? "", shipment.trackingNumber ?? "")
      ? shipment.trackingUrl
      : "",
  );
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const suggested = trackingUrlFor(carrierCode, trackingNumber);
  const editing = Boolean(shipment);

  const values = {
    carrierCode: carrierCode as (typeof CARRIERS)[number]["code"],
    carrierName: carrierCode === "other" ? carrierName : undefined,
    trackingNumber,
    trackingUrl,
  };

  const submit = async () => {
    setErrors({});
    const result = editing
      ? await run(
          () => updateShipmentAction({ ...values, shipmentId: shipment!.id }),
          "Tracking updated",
        )
      : await run(
          () => createShipmentAction({ ...values, orderId, note: note || undefined }),
          "Shipment created. The customer's tracking notification is queued.",
        );
    if (!result.ok) {
      setErrors(result.fieldErrors ?? {});
      return false;
    }
    onDone?.();
  };

  const field = (name: string) =>
    errors[name] ? (
      <p id={`${id}-${name}-error`} className="text-xs text-destructive">
        {errors[name]}
      </p>
    ) : null;
  const described = (name: string, hint?: string) =>
    [errors[name] ? `${id}-${name}-error` : null, hint].filter(Boolean).join(" ") || undefined;
  const ready = Boolean(
    carrierCode && trackingNumber.trim() && (carrierCode !== "other" || carrierName.trim()),
  );

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor={`${id}-carrier`} className="text-sm font-medium">
            Carrier
          </label>
          <select
            id={`${id}-carrier`}
            value={carrierCode}
            onChange={(event) => setCarrierCode(event.target.value)}
            aria-invalid={Boolean(errors.carrierCode) || undefined}
            aria-describedby={described("carrierCode")}
            className="h-10 w-full border border-input bg-card px-2 text-sm"
          >
            <option value="" disabled>
              Choose a carrier
            </option>
            {CARRIERS.map((carrier) => (
              <option key={carrier.code} value={carrier.code}>
                {carrier.name}
              </option>
            ))}
          </select>
          {field("carrierCode")}
        </div>
        {carrierCode === "other" ? (
          <div className="space-y-1.5">
            <label htmlFor={`${id}-carrier-name`} className="text-sm font-medium">
              Carrier name
            </label>
            <Input
              id={`${id}-carrier-name`}
              value={carrierName}
              maxLength={80}
              onChange={(event) => setCarrierName(event.target.value)}
              aria-invalid={Boolean(errors.carrierName) || undefined}
              aria-describedby={described("carrierName")}
              className="bg-card"
            />
            {field("carrierName")}
          </div>
        ) : null}
        <div className="space-y-1.5">
          <label htmlFor={`${id}-tracking`} className="text-sm font-medium">
            Tracking number
          </label>
          <Input
            id={`${id}-tracking`}
            value={trackingNumber}
            maxLength={64}
            autoComplete="off"
            onChange={(event) => setTrackingNumber(event.target.value)}
            aria-invalid={Boolean(errors.trackingNumber) || undefined}
            aria-describedby={described("trackingNumber")}
            className="bg-card font-mono"
          />
          {field("trackingNumber")}
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <label htmlFor={`${id}-url`} className="text-sm font-medium">
            Tracking link <span className="font-normal text-muted-foreground">(optional)</span>
          </label>
          <Input
            id={`${id}-url`}
            type="url"
            inputMode="url"
            value={trackingUrl}
            maxLength={500}
            placeholder={suggested ?? "https://"}
            onChange={(event) => setTrackingUrl(event.target.value)}
            aria-invalid={Boolean(errors.trackingUrl) || undefined}
            aria-describedby={described("trackingUrl", `${id}-url-hint`)}
            className="bg-card"
          />
          <p id={`${id}-url-hint`} className="text-xs text-muted-foreground">
            {suggested
              ? "Leave empty to use the carrier's tracking page shown above."
              : "Paste the carrier's tracking page, if it has one."}
          </p>
          {field("trackingUrl")}
        </div>
        {!editing ? (
          <div className="space-y-1.5 sm:col-span-2">
            <label htmlFor={`${id}-note`} className="text-sm font-medium">
              Note <span className="font-normal text-muted-foreground">(internal, optional)</span>
            </label>
            <Input
              id={`${id}-note`}
              value={note}
              maxLength={500}
              onChange={(event) => setNote(event.target.value)}
              className="bg-card"
            />
          </div>
        ) : null}
      </div>
      <ConfirmDialog
        trigger={
          <Button type="button" disabled={!ready}>
            <Truck aria-hidden="true" data-icon="inline-start" />
            {editing ? "Save tracking" : "Create shipment"}
          </Button>
        }
        title={editing ? "Save the new tracking details?" : "Create this shipment?"}
        description={
          <>
            <p>
              {CARRIERS.find((carrier) => carrier.code === carrierCode)?.name ?? "Carrier"}
              {carrierCode === "other" && carrierName ? ` (${carrierName})` : ""} ·{" "}
              <span className="font-mono">{trackingNumber.trim()}</span>
            </p>
            <p>
              {editing
                ? "If the tracking number changed, the customer gets the new one."
                : "This queues the customer's tracking notification. It can't be unsent."}
            </p>
          </>
        }
        confirmLabel={editing ? "Save" : "Create shipment"}
        onConfirm={submit}
      />
    </div>
  );
}

// -----------------------------------------------------------------------------
// Panel
// -----------------------------------------------------------------------------

export function FulfillmentPanel({
  orderId,
  stage,
  fulfillmentStatus,
  shipment,
  canCancel,
  canManage,
  refundable,
}: {
  orderId: string;
  stage: OrderStage;
  fulfillmentStatus: FulfillmentStatus;
  shipment: OpenShipment | null;
  /** The order can still be cancelled (nothing has shipped). */
  canCancel: boolean;
  /** Owner/admin: may cancel (and refund). */
  canManage: boolean;
  refundable: { amount: number; currency: string; providerLabel: string } | null;
}) {
  const run = useRunner();
  const [editing, setEditing] = useState(false);
  const [restock, setRestock] = useState(true);
  const [returnNote, setReturnNote] = useState("");
  const [reason, setReason] = useState("");
  const [refundOnCancel, setRefundOnCancel] = useState(true);
  const id = useId();
  const expected = fulfillmentStatus;

  return (
    <div className="space-y-4">
      <WorkflowSteps stage={stage} />

      {stage === "PENDING_PAYMENT" ? (
        <p className="text-sm text-muted-foreground">
          Waiting for a verified payment. Fulfilment unlocks automatically once Stripe or PayPal
          confirms it; it can&apos;t be marked paid by hand.
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {stage === "PAID" ? (
          <ConfirmDialog
            trigger={
              <Button type="button">
                <PackageOpen aria-hidden="true" data-icon="inline-start" /> Mark as processing
              </Button>
            }
            title="Start processing this order?"
            description={
              <p>Fulfilment moves forward only; this step is recorded in the history.</p>
            }
            confirmLabel="Mark as processing"
            onConfirm={async () => {
              const result = await run(
                () => markProcessingAction({ orderId, expected }),
                "Marked as processing",
              );
              if (!result.ok) return false;
            }}
          />
        ) : null}
        {stage === "PROCESSING" ? (
          <ConfirmDialog
            trigger={
              <Button type="button">
                <PackageCheck aria-hidden="true" data-icon="inline-start" /> Mark as packed
              </Button>
            }
            title="Mark this order as packed?"
            description={<p>Next, create the shipment with the carrier and tracking number.</p>}
            confirmLabel="Mark as packed"
            onConfirm={async () => {
              const result = await run(
                () => markPackedAction({ orderId, expected }),
                "Marked as packed",
              );
              if (!result.ok) return false;
            }}
          />
        ) : null}
        {stage === "PACKED" && shipment?.status === "PENDING" ? (
          <ConfirmDialog
            trigger={
              <Button type="button">
                <Truck aria-hidden="true" data-icon="inline-start" /> Mark as shipped
              </Button>
            }
            title="Hand this order to the carrier?"
            description={
              <p>
                {shipment.carrier} · <span className="font-mono">{shipment.trackingNumber}</span>.
                The customer&apos;s shipped notification is queued. This can&apos;t be undone.
              </p>
            }
            confirmLabel="Mark as shipped"
            onConfirm={async () => {
              const result = await run(
                () => markShippedAction({ orderId, expected }),
                "Marked as shipped",
              );
              if (!result.ok) return false;
            }}
          />
        ) : null}
        {stage === "SHIPPED" ? (
          <ConfirmDialog
            trigger={
              <Button type="button">
                <Check aria-hidden="true" data-icon="inline-start" /> Mark as delivered
              </Button>
            }
            title="Mark this order as delivered?"
            description={<p>This completes the order. It can&apos;t be undone.</p>}
            confirmLabel="Mark as delivered"
            onConfirm={async () => {
              const result = await run(
                () => markDeliveredAction({ orderId, expected }),
                "Marked as delivered",
              );
              if (!result.ok) return false;
            }}
          />
        ) : null}
        {stage === "SHIPPED" || stage === "DELIVERED" ? (
          <ConfirmDialog
            trigger={
              <Button type="button" variant="outline">
                <Undo2 aria-hidden="true" data-icon="inline-start" /> Mark as returned
              </Button>
            }
            title="Record this order as returned?"
            description={<p>Refunds are separate: issue one from Refunds if needed.</p>}
            confirmLabel="Mark as returned"
            destructive
            onConfirm={async () => {
              const result = await run(
                () =>
                  markReturnedAction({ orderId, expected, restock, note: returnNote || undefined }),
                restock ? "Marked as returned and restocked" : "Marked as returned",
              );
              if (!result.ok) return false;
            }}
          >
            <div className="space-y-3">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={restock}
                  onChange={(event) => setRestock(event.target.checked)}
                  className="size-4 accent-[var(--foreground)]"
                />
                Put the items back into stock
              </label>
              <div className="space-y-1.5">
                <label htmlFor={`${id}-return-note`} className="text-sm font-medium">
                  Note <span className="font-normal text-muted-foreground">(optional)</span>
                </label>
                <Input
                  id={`${id}-return-note`}
                  value={returnNote}
                  maxLength={500}
                  onChange={(event) => setReturnNote(event.target.value)}
                />
              </div>
            </div>
          </ConfirmDialog>
        ) : null}
        {canCancel && canManage ? (
          <ConfirmDialog
            trigger={
              <Button type="button" variant="outline" className="text-destructive">
                <Ban aria-hidden="true" data-icon="inline-start" /> Cancel order
              </Button>
            }
            title="Cancel this order?"
            description={
              <p>
                Reserved or sold stock goes back on sale
                {shipment ? " and the unshipped label is voided" : ""}. This can&apos;t be undone.
              </p>
            }
            confirmLabel="Cancel order"
            destructive
            onConfirm={async () => {
              if (reason.trim().length < 3) {
                toast.error("Say why the order is cancelled.");
                return false;
              }
              const result = await run(
                () =>
                  cancelOrderAction({
                    orderId,
                    reason,
                    refund: Boolean(refundable) && refundOnCancel,
                  }),
                (data) => {
                  const refund = (
                    data as { refund: { status: string; amount: number; error?: string } | null }
                  ).refund;
                  if (!refund) return "Order cancelled";
                  if (refund.status === "FAILED") {
                    return `Order cancelled, but the refund didn't go through: ${refund.error ?? "try again from Refunds"}`;
                  }
                  return `Order cancelled and ${formatPrice(refund.amount, refundable!.currency)} refunded (${refund.status.toLowerCase()})`;
                },
              );
              if (!result.ok) return false;
            }}
          >
            <div className="space-y-3">
              <div className="space-y-1.5">
                <label htmlFor={`${id}-reason`} className="text-sm font-medium">
                  Reason
                </label>
                <Input
                  id={`${id}-reason`}
                  value={reason}
                  maxLength={255}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="e.g. Customer asked to cancel"
                />
              </div>
              {refundable ? (
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={refundOnCancel}
                    onChange={(event) => setRefundOnCancel(event.target.checked)}
                    className="mt-0.5 size-4 accent-[var(--foreground)]"
                  />
                  Refund {formatPrice(refundable.amount, refundable.currency)} through{" "}
                  {refundable.providerLabel}
                </label>
              ) : null}
            </div>
          </ConfirmDialog>
        ) : null}
      </div>

      {stage === "PACKED" && !shipment ? (
        <section aria-labelledby={`${id}-create`} className="space-y-3 border-t border-border pt-4">
          <h3 id={`${id}-create`} className="text-sm font-semibold">
            Create shipment
          </h3>
          <ShipmentForm orderId={orderId} />
        </section>
      ) : null}

      {shipment &&
      (shipment.status === "PENDING" ||
        shipment.status === "SHIPPED" ||
        shipment.status === "IN_TRANSIT") ? (
        <section className="space-y-3 border-t border-border pt-4" aria-label="Open shipment">
          {editing ? (
            <ShipmentForm orderId={orderId} shipment={shipment} onDone={() => setEditing(false)} />
          ) : (
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(true)}>
              <Pencil aria-hidden="true" data-icon="inline-start" /> Edit tracking
            </Button>
          )}
          {editing ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)}>
              Close
            </Button>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

// -----------------------------------------------------------------------------
// Internal notes
// -----------------------------------------------------------------------------

export function OrderNoteForm({ orderId }: { orderId: string }) {
  const id = useId();
  const run = useRunner();
  const [body, setBody] = useState("");
  const [pending, setPending] = useState(false);
  return (
    <form
      className="space-y-2"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!body.trim()) return;
        setPending(true);
        const result = await run(() => addOrderNoteAction({ orderId, body }), "Note added");
        setPending(false);
        if (result.ok) setBody("");
      }}
    >
      <label htmlFor={`${id}-note`} className="text-sm font-medium">
        Add a note <span className="font-normal text-muted-foreground">(staff only)</span>
      </label>
      <textarea
        id={`${id}-note`}
        value={body}
        maxLength={2000}
        rows={3}
        onChange={(event) => setBody(event.target.value)}
        className="w-full border border-input bg-card px-3 py-2 text-sm"
      />
      <Button type="submit" variant="outline" size="sm" disabled={pending || !body.trim()}>
        {pending ? "Saving…" : "Add note"}
      </Button>
    </form>
  );
}
