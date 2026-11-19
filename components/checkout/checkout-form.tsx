"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Check, ChevronDown, Loader2, Lock } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import {
  FormProvider,
  get,
  useForm,
  useFormContext,
  useWatch,
  type FieldPath,
} from "react-hook-form";

import { DiscountForm, SummaryLines, SummaryTotals } from "@/components/checkout/summary";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  getCheckoutQuoteAction,
  startCheckoutAction,
  type CheckoutOrder,
} from "@/lib/actions/checkout";
import type { CartSnapshot } from "@/lib/cart/snapshot";
import { addressFormatFor } from "@/lib/checkout/regions";
import { formatPrice } from "@/lib/format/currency";
import type { CheckoutConfig, ResumableCheckout } from "@/lib/storefront/checkout";
import { cn } from "@/lib/utils";
import {
  checkoutDetailsSchema,
  type CheckoutDetails,
  type CheckoutDetailsInput,
} from "@/lib/validations/checkout";

/**
 * The payment step (Stripe.js and the PayPal SDK wrappers) loads only once
 * the shopper reaches it, keeping the details form light.
 */
const PaymentStep = dynamic(
  () => import("@/components/checkout/payment-step").then((module) => module.PaymentStep),
  {
    loading: () => (
      <div aria-busy="true" aria-label="Loading payment" className="h-40 animate-pulse bg-muted" />
    ),
  },
);

type FieldName = FieldPath<CheckoutDetailsInput>;

const selectClassName =
  "h-11 w-full appearance-none rounded-none border border-input bg-transparent bg-[url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' fill='none' stroke='%23181817' stroke-width='1.5' viewBox='0 0 24 24'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")] bg-[length:12px] bg-[right_0.75rem_center] bg-no-repeat pr-9 pl-3 text-base outline-none focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring/50 aria-invalid:border-destructive md:h-10 md:text-sm";

function useFieldError(name: FieldName): string | undefined {
  const {
    formState: { errors },
  } = useFormContext<CheckoutDetailsInput>();
  const error: unknown = get(errors, name);
  return error &&
    typeof error === "object" &&
    "message" in error &&
    typeof error.message === "string"
    ? error.message
    : undefined;
}

function FieldShell({
  id,
  label,
  error,
  hint,
  className,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={id} className="block text-xs font-medium">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

function TextField({
  name,
  label,
  hint,
  className,
  onBlur,
  ...inputProps
}: {
  name: FieldName;
  label: string;
  hint?: string;
  className?: string;
} & Omit<React.ComponentProps<"input">, "name" | "id" | "className">) {
  const id = useId();
  const { register } = useFormContext<CheckoutDetailsInput>();
  const error = useFieldError(name);
  const field = register(name);
  return (
    <FieldShell id={id} label={label} error={error} hint={hint} className={className}>
      <Input
        id={id}
        {...field}
        {...inputProps}
        onBlur={(event) => {
          void field.onBlur(event);
          onBlur?.(event);
        }}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
      />
    </FieldShell>
  );
}

function AddressFields({
  prefix,
  countries,
  autoCompleteSection,
}: {
  prefix: "shippingAddress" | "billingAddress";
  countries: CheckoutConfig["countries"];
  autoCompleteSection: "shipping" | "billing";
}) {
  const countryId = useId();
  const regionId = useId();
  const { register, setValue, control } = useFormContext<CheckoutDetailsInput>();
  const country = useWatch({ control, name: `${prefix}.country` }) ?? countries[0]?.code ?? "US";
  const format = addressFormatFor(country);
  const countryError = useFieldError(`${prefix}.country`);
  const regionError = useFieldError(`${prefix}.region`);
  const ac = (token: string) => `section-${autoCompleteSection} ${autoCompleteSection} ${token}`;

  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-6">
      <FieldShell
        id={countryId}
        label="Country"
        error={countryError}
        className="col-span-2 sm:col-span-6"
      >
        <select
          id={countryId}
          {...register(`${prefix}.country`, {
            onChange: () => setValue(`${prefix}.region`, ""),
          })}
          autoComplete={ac("country")}
          className={selectClassName}
          aria-invalid={countryError ? true : undefined}
        >
          {countries.map((option) => (
            <option key={option.code} value={option.code}>
              {option.name}
            </option>
          ))}
        </select>
      </FieldShell>
      <TextField
        name={`${prefix}.firstName`}
        label="First name"
        autoComplete={ac("given-name")}
        className="col-span-1 sm:col-span-3"
      />
      <TextField
        name={`${prefix}.lastName`}
        label="Last name"
        autoComplete={ac("family-name")}
        className="col-span-1 sm:col-span-3"
      />
      <TextField
        name={`${prefix}.line1`}
        label="Address"
        autoComplete={ac("address-line1")}
        className="col-span-2 sm:col-span-6"
      />
      <TextField
        name={`${prefix}.line2`}
        label="Apartment, suite, etc. (optional)"
        autoComplete={ac("address-line2")}
        className="col-span-2 sm:col-span-6"
      />
      <TextField
        name={`${prefix}.city`}
        label="City"
        autoComplete={ac("address-level2")}
        className="col-span-2 sm:col-span-2"
      />
      {format.regions ? (
        <FieldShell
          id={regionId}
          label={format.regionLabel}
          error={regionError}
          className="col-span-1 sm:col-span-2"
        >
          <select
            id={regionId}
            {...register(`${prefix}.region`)}
            autoComplete={ac("address-level1")}
            className={selectClassName}
            aria-invalid={regionError ? true : undefined}
          >
            <option value="">Select</option>
            {format.regions.map((option) => (
              <option key={option.code} value={option.code}>
                {option.name}
              </option>
            ))}
          </select>
        </FieldShell>
      ) : (
        <TextField
          name={`${prefix}.region`}
          label={format.regionLabel}
          autoComplete={ac("address-level1")}
          className="col-span-1 sm:col-span-2"
        />
      )}
      <TextField
        name={`${prefix}.postalCode`}
        label={format.postalLabel}
        autoComplete={ac("postal-code")}
        autoCapitalize="characters"
        className="col-span-1 sm:col-span-2"
      />
    </div>
  );
}

const STEPS = ["Details", "Payment", "Confirmation"] as const;

/** Where the shopper is in the flow: details, then payment, then the order page. */
function CheckoutSteps({ current }: { current: 1 | 2 }) {
  return (
    <ol aria-label="Checkout steps" className="flex items-center gap-3">
      {STEPS.map((label, index) => {
        const step = index + 1;
        const state = step < current ? "done" : step === current ? "current" : "upcoming";
        return (
          <li key={label} className="flex min-w-0 items-center gap-3">
            {index > 0 ? (
              <span
                aria-hidden="true"
                className={cn(
                  "h-px w-6 shrink-0 transition-colors duration-300 sm:w-10",
                  state === "upcoming" ? "bg-border" : "bg-foreground",
                )}
              />
            ) : null}
            <span
              aria-current={state === "current" ? "step" : undefined}
              className={cn(
                "eyebrow inline-flex items-center gap-2 transition-colors duration-300",
                state === "upcoming" ? "text-muted-foreground" : "text-foreground",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "grid size-5 shrink-0 place-items-center rounded-full border text-[0.6875rem] tracking-normal transition-colors duration-300",
                  state === "current" && "border-foreground bg-foreground text-background",
                  state === "done" && "border-foreground",
                  state === "upcoming" && "border-border",
                )}
              >
                {state === "done" ? <Check className="size-3" /> : step}
              </span>
              {/* Phones show only the current step's label; the rest stay readable to screen readers. */}
              <span className={cn(state !== "current" && "max-sm:sr-only")}>{label}</span>
              {state === "done" ? <span className="sr-only"> (completed)</span> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Section({
  step,
  title,
  children,
}: {
  step: number;
  title: string;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="space-y-5 border-t border-border pt-8 first:border-t-0 first:pt-0"
    >
      <h2 id={id} className="flex items-baseline gap-3">
        <span className="font-mono text-xs text-muted-foreground">0{step}</span>
        <span className="display text-3xl">{title}</span>
      </h2>
      {children}
    </section>
  );
}

function SummaryPanel({
  summary,
  pending,
  locked,
  onDiscountChange,
}: {
  summary: CartSnapshot;
  pending: boolean;
  /** Once the order exists its totals are fixed: the code can't change mid-payment. */
  locked: boolean;
  onDiscountChange: () => void;
}) {
  return (
    <div className="space-y-6">
      <SummaryLines summary={summary} />
      {locked ? (
        summary.discount?.status === "applied" ? (
          <p className="font-mono text-xs text-muted-foreground">
            Code {summary.discount.code} applied
          </p>
        ) : null
      ) : (
        <DiscountForm summary={summary} onChange={onDiscountChange} />
      )}
      <SummaryTotals summary={summary} pending={pending} mode="checkout" />
    </div>
  );
}

function newAttemptId() {
  return crypto.randomUUID();
}

/**
 * Guest checkout. Collects contact, delivery, shipping method, and payment
 * choice; the order summary is re-quoted on the server whenever the
 * destination or shipping method changes. Submitting creates a pending order
 * (with stock held) and moves to the payment step. No amounts are sent.
 */
function DetailsRecap({
  values,
  methodName,
}: {
  values: CheckoutDetailsInput;
  methodName: string | null;
}) {
  const address = values.shippingAddress;
  return (
    <dl className="grid gap-4 border border-border bg-card p-4 text-sm sm:grid-cols-3">
      <div>
        <dt className="eyebrow text-muted-foreground">Contact</dt>
        <dd className="mt-1 break-words">{values.email}</dd>
      </div>
      <div>
        <dt className="eyebrow text-muted-foreground">Ship to</dt>
        <dd className="mt-1">
          {address.firstName} {address.lastName}
          <br />
          {address.line1}
          {address.line2 ? `, ${address.line2}` : ""}
          <br />
          {address.city}
          {address.region ? `, ${address.region}` : ""} {address.postalCode} · {address.country}
        </dd>
      </div>
      <div>
        <dt className="eyebrow text-muted-foreground">Method</dt>
        <dd className="mt-1">{methodName ?? "—"}</dd>
      </div>
    </dl>
  );
}

const PAYPAL_CANCELLED_NOTICE =
  "You cancelled in PayPal, so nothing was charged. Your items are still held: pay with PayPal again or by card.";

export function CheckoutForm({
  initialSummary,
  config,
  resume = null,
  paypalCancelled = false,
}: {
  initialSummary: CartSnapshot;
  config: CheckoutConfig;
  /** A checkout this bag already started: open straight at the payment step. */
  resume?: ResumableCheckout | null;
  /** The buyer came back from a cancelled PayPal redirect. */
  paypalCancelled?: boolean;
}) {
  const router = useRouter();
  const [order, setOrder] = useState<CheckoutOrder | null>(resume?.order ?? null);
  const paymentHeading = useRef<HTMLHeadingElement>(null);
  const [summary, setSummary] = useState(initialSummary);
  const [quotePending, setQuotePending] = useState(false);
  const [quoteVersion, setQuoteVersion] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const attempt = useRef<string | null>(null);
  const quoteSequence = useRef(0);

  const form = useForm<CheckoutDetailsInput, unknown, CheckoutDetails>({
    resolver: zodResolver(checkoutDetailsSchema),
    mode: "onTouched",
    // Hidden sections (e.g. billing when "same as shipping") drop out of validation.
    shouldUnregister: true,
    defaultValues: resume?.details ?? {
      email: "",
      phone: "",
      acceptsMarketing: false,
      shippingAddress: {
        country: config.countries[0]?.code ?? "US",
        firstName: "",
        lastName: "",
        line1: "",
        line2: "",
        city: "",
        region: "",
        postalCode: "",
      },
      billingSameAsShipping: true,
      shippingMethodCode: initialSummary.shippingMethodCode ?? "",
      // Chosen on the payment step; the order records the provider actually used.
      paymentProvider: config.providers[0] ?? "STRIPE",
      customerNote: "",
    },
  });
  const { control, register, handleSubmit, getValues, setValue, setError, setFocus } = form;

  const [country, region, shippingMethodCode, billingSame] = useWatch({
    control,
    name: [
      "shippingAddress.country",
      "shippingAddress.region",
      "shippingMethodCode",
      "billingSameAsShipping",
    ],
  });

  // Live server quote for the destination and method.
  useEffect(() => {
    const sequence = ++quoteSequence.current;
    const timer = window.setTimeout(() => {
      setQuotePending(true);
      getCheckoutQuoteAction({
        country,
        region: region || undefined,
        shippingMethodCode: shippingMethodCode || undefined,
        email: getValues("email") || undefined,
      })
        .then((result) => {
          if (sequence !== quoteSequence.current) return;
          if (!result.ok) return;
          setSummary(result.summary);
          const resolved = result.summary.shippingMethodCode;
          if (resolved && resolved !== getValues("shippingMethodCode")) {
            setValue("shippingMethodCode", resolved, { shouldValidate: true });
          }
        })
        .catch(() => {
          if (sequence === quoteSequence.current) {
            setFormError("We couldn't update your order summary. Check your connection.");
          }
        })
        .finally(() => {
          if (sequence === quoteSequence.current) setQuotePending(false);
        });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [country, region, shippingMethodCode, quoteVersion, getValues, setValue]);

  const submitDetails = async (values: CheckoutDetails) => {
    setFormError(null);
    setSubmitting(true);
    attempt.current ??= newAttemptId();
    try {
      const result = await startCheckoutAction({ attemptId: attempt.current, details: values });
      if (result.ok) {
        // A later edit + resubmit is a new attempt that replaces this order.
        attempt.current = null;
        setOrder(result.order);
        setSubmitting(false);
        window.requestAnimationFrame(() => {
          paymentHeading.current?.focus();
          paymentHeading.current?.scrollIntoView({ block: "start" });
        });
        return;
      }
      // Nothing was created; the next submit is a new attempt.
      attempt.current = null;
      setFormError(result.error);
      if (result.summary) setSummary(result.summary);
      const entries = Object.entries(result.fieldErrors ?? {});
      for (const [path, message] of entries) {
        setError(path as FieldName, { type: "server", message });
      }
      const first = entries[0]?.[0];
      if (first) setFocus(first as FieldName);
    } catch {
      attempt.current = null;
      setFormError("We couldn't reach the server. Check your connection and try again.");
    }
    setSubmitting(false);
  };

  if (summary.lines.length === 0) {
    return (
      <div className="mx-auto max-w-md py-16 text-center">
        <p className="display text-4xl">Your bag is empty</p>
        <p className="mt-2 text-sm text-muted-foreground">
          Your bag changed in another tab or expired.
        </p>
        <Button asChild size="lg" className="mt-6">
          <Link href="/shop">Shop all</Link>
        </Button>
      </div>
    );
  }

  const blocked = !summary.isPurchasable;
  const total = formatPrice(summary.total, summary.currency);
  const refreshQuote = () => setQuoteVersion((version) => version + 1);

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-16">
      {/* Mobile: collapsible summary above the form. */}
      <details className="disclosure group/summary -mx-4 border-y border-border bg-card sm:-mx-6 lg:hidden">
        <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 px-4 sm:px-6 [&::-webkit-details-marker]:hidden">
          <span className="eyebrow inline-flex items-center gap-2">
            <span className="group-open/summary:hidden">Show order summary</span>
            <span className="hidden group-open/summary:inline">Hide order summary</span>
            <ChevronDown
              aria-hidden="true"
              className="size-4 transition-transform group-open/summary:rotate-180"
            />
          </span>
          <span className="font-mono text-sm">{total}</span>
        </summary>
        <div className="px-4 pt-2 pb-6 sm:px-6">
          <SummaryPanel
            summary={summary}
            pending={quotePending}
            locked={order !== null}
            onDiscountChange={refreshQuote}
          />
        </div>
      </details>

      <div className="space-y-10">
        <CheckoutSteps current={order ? 2 : 1} />
        {order ? (
          <section aria-labelledby="checkout-payment" className="space-y-5">
            <h2
              id="checkout-payment"
              ref={paymentHeading}
              tabIndex={-1}
              className="flex items-baseline gap-3 outline-none"
            >
              <span className="font-mono text-xs text-muted-foreground">05</span>
              <span className="display text-3xl">Payment</span>
            </h2>
            <DetailsRecap
              values={getValues()}
              methodName={
                summary.shippingMethods.find(
                  (method) => method.code === getValues("shippingMethodCode"),
                )?.name ?? null
              }
            />
            <PaymentStep
              order={order}
              providers={config.providers}
              stripePublishableKey={config.stripePublishableKey}
              paypalClientId={config.paypalClientId}
              paypalEnvironment={config.paypalEnvironment}
              initialNotice={paypalCancelled ? PAYPAL_CANCELLED_NOTICE : null}
              onEdit={() => setOrder(null)}
              onExpired={() => {
                setOrder(null);
                refreshQuote();
                router.refresh();
              }}
            />
          </section>
        ) : null}
        <FormProvider {...form}>
          <form
            onSubmit={(event) => void handleSubmit(submitDetails)(event)}
            noValidate
            hidden={order !== null}
            className="space-y-10"
            aria-label="Checkout"
          >
            <input type="hidden" {...register("paymentProvider")} />
            <Section step={1} title="Contact">
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField
                  name="email"
                  label="Email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  hint="For your receipt and order updates."
                  className="sm:col-span-2"
                  onBlur={refreshQuote}
                />
                <TextField
                  name="phone"
                  label="Phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  hint="Only used for delivery questions."
                  className="sm:col-span-2"
                />
              </div>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
                <input
                  type="checkbox"
                  {...register("acceptsMarketing")}
                  className="size-4 accent-[var(--foreground)]"
                />
                Email me about new drops and restocks
              </label>
            </Section>

            <Section step={2} title="Delivery">
              <AddressFields
                prefix="shippingAddress"
                countries={config.countries}
                autoCompleteSection="shipping"
              />
            </Section>

            <Section step={3} title="Shipping">
              <fieldset className="space-y-2" aria-busy={quotePending || undefined}>
                <legend className="sr-only">Shipping method</legend>
                {summary.shippingMethods.map((method) => (
                  <label
                    key={method.code}
                    className="flex min-h-16 cursor-pointer items-center gap-3 border border-input px-4 py-3 transition-colors has-[:checked]:border-foreground has-[:checked]:bg-card has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring"
                  >
                    <input
                      type="radio"
                      value={method.code}
                      {...register("shippingMethodCode")}
                      className="size-4 shrink-0 accent-[var(--foreground)]"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{method.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {method.description ?? `${method.minDays}–${method.maxDays} business days`}
                      </span>
                    </span>
                    <span className="font-mono text-sm">
                      {method.isFree ? "Free" : formatPrice(method.price, summary.currency)}
                    </span>
                  </label>
                ))}
                {summary.shippingMethods.length === 0 ? (
                  <p className="text-sm text-destructive">
                    We don&apos;t ship to this address yet.
                  </p>
                ) : null}
              </fieldset>
            </Section>

            <Section step={4} title="Billing">
              <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
                <input
                  type="checkbox"
                  {...register("billingSameAsShipping")}
                  className="size-4 accent-[var(--foreground)]"
                />
                Billing address is the same as delivery
              </label>
              {billingSame === false ? (
                <div className="space-y-4">
                  <h3 className="eyebrow">Billing address</h3>
                  <AddressFields
                    prefix="billingAddress"
                    countries={config.countries}
                    autoCompleteSection="billing"
                  />
                </div>
              ) : null}
            </Section>

            <details className="disclosure group/note border-t border-border pt-6">
              <summary className="eyebrow flex min-h-11 cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
                Add an order note (optional)
                <ChevronDown
                  aria-hidden="true"
                  className="size-4 transition-transform group-open/note:rotate-180"
                />
              </summary>
              <div className="pt-3">
                <label htmlFor="customer-note" className="sr-only">
                  Order note
                </label>
                <Textarea
                  id="customer-note"
                  rows={3}
                  maxLength={500}
                  {...register("customerNote")}
                />
              </div>
            </details>

            <div className="space-y-3 border-t border-border pt-8">
              {formError ? (
                <p
                  role="alert"
                  className="border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive"
                >
                  {formError}
                </p>
              ) : null}
              {blocked ? (
                <p className="text-sm text-destructive">
                  Some items in your bag need attention.{" "}
                  <Link href="/cart" className="underline underline-offset-4">
                    Review your bag
                  </Link>
                </p>
              ) : null}
              <Button
                type="submit"
                size="lg"
                className="h-14 w-full text-sm"
                disabled={
                  submitting ||
                  blocked ||
                  summary.shippingMethods.length === 0 ||
                  config.providers.length === 0
                }
              >
                {submitting ? (
                  <Loader2 aria-hidden="true" className="animate-spin" />
                ) : (
                  <Lock aria-hidden="true" data-icon="inline-start" />
                )}
                {submitting ? "Reserving your items…" : `Continue to payment · ${total}`}
              </Button>
              {config.providers.length === 0 ? (
                <p className="text-center text-sm text-destructive">
                  Payments aren&apos;t available right now. Please try again later.
                </p>
              ) : (
                <p className="text-center text-xs text-muted-foreground">
                  Your items are held for {config.reservationMinutes} minutes while you pay. Nothing
                  is charged on this step.
                </p>
              )}
            </div>
          </form>
        </FormProvider>
      </div>

      {/* Desktop: sticky summary beside the form. */}
      <aside aria-label="Order summary" className="hidden lg:block">
        <div className="sticky top-8 space-y-6 bg-card p-6">
          <h2 className="display text-3xl">Order summary</h2>
          <SummaryPanel
            summary={summary}
            pending={quotePending}
            locked={order !== null}
            onDiscountChange={refreshQuote}
          />
        </div>
      </aside>
    </div>
  );
}
