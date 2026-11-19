"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, CircleAlert, Loader2, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import {
  Controller,
  FormProvider,
  useFieldArray,
  useForm,
  useFormContext,
  useWatch,
  type FieldValues,
} from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";

import { applyServerErrors } from "@/components/admin/content/document-workflow";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import {
  CheckboxField,
  EditorSection,
  Field,
  LinesField,
  NumberField,
  SelectField,
  TextAreaField,
  TextField,
  selectClass,
  useFieldError,
} from "@/components/admin/form/fields";
import { MediaField } from "@/components/admin/form/pickers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  applyDefaultThresholdAction,
  changeCurrencyAction,
  saveSettingsAction,
} from "@/lib/actions/admin-settings";
import { BRAND } from "@/lib/brand";
import type { PaymentKeyStatus } from "@/lib/services/admin-settings";
import type { MediaItem } from "@/lib/services/media";
import {
  CHECKOUT_PAYMENT_PROVIDERS,
  PAYMENT_METHODS,
  SOCIAL_LABELS,
  SOCIAL_PLATFORMS,
  SUPPORTED_CURRENCIES,
  settingSchemas,
  type SettingValue,
} from "@/lib/validations/settings";

type Key =
  "store" | "seo" | "shipping" | "tax" | "payments" | "inventory" | "reviews" | "newsletter";

/** Shared submit/reset logic for one settings section. */
function SettingsForm<K extends Key>({
  settingKey,
  initial,
  children,
}: {
  settingKey: K;
  initial: SettingValue<K>;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const form = useForm<FieldValues>({
    resolver: zodResolver(
      settingSchemas[settingKey] as unknown as z.ZodType<FieldValues, FieldValues>,
    ),
    defaultValues: initial as FieldValues,
    mode: "onBlur",
  });
  const dirty = form.formState.isDirty;
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const submit = form.handleSubmit(async () => {
    const value = form.getValues();
    const result = await saveSettingsAction({ key: settingKey, value } as never);
    if (!result.ok) {
      applyServerErrors(form, result);
      toast.error(result.error);
      return;
    }
    toast.success(result.data.changed.length ? "Settings saved" : "No changes to save");
    form.reset(value);
    router.refresh();
  });

  return (
    <FormProvider {...form}>
      <form noValidate onSubmit={(event) => void submit(event)} className="space-y-4">
        {children}
        <div className="sticky bottom-0 z-20 -mx-4 flex flex-wrap items-center justify-end gap-2 border-t border-border bg-background/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md sm:-mx-6 sm:px-6">
          <p className="mr-auto text-xs" role="status" aria-live="polite">
            {dirty ? <span className="text-highlight">Unsaved changes</span> : null}
          </p>
          <Button
            type="button"
            variant="outline"
            disabled={!dirty || form.formState.isSubmitting}
            onClick={() => form.reset(initial as FieldValues)}
          >
            Discard
          </Button>
          <Button type="submit" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? (
              <Loader2 aria-hidden="true" className="animate-spin" />
            ) : null}
            Save
          </Button>
        </div>
      </form>
    </FormProvider>
  );
}

// -----------------------------------------------------------------------------
// Field helpers
// -----------------------------------------------------------------------------

/** Edits integer minor units as a "12.50" string. Invalid input becomes NaN (a validation error). */
function MinorMoneyField({
  name,
  label,
  hint,
  currency,
  nullable = false,
}: {
  name: string;
  label: string;
  hint?: React.ReactNode;
  currency: string;
  nullable?: boolean;
}) {
  const id = useId();
  const { control } = useFormContext();
  const error = useFieldError(name);
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <MinorMoneyInput
          id={id}
          label={label}
          hint={hint}
          error={error}
          currency={currency}
          value={typeof field.value === "number" ? field.value : null}
          onChange={(minor) => field.onChange(minor === null && !nullable ? Number.NaN : minor)}
          onBlur={field.onBlur}
          nullable={nullable}
        />
      )}
    />
  );
}

function MinorMoneyInput({
  id,
  label,
  hint,
  error,
  currency,
  value,
  onChange,
  onBlur,
  nullable,
}: {
  id: string;
  label: string;
  hint?: React.ReactNode;
  error?: string;
  currency: string;
  value: number | null;
  onChange: (minor: number | null) => void;
  onBlur: () => void;
  nullable: boolean;
}) {
  const [text, setText] = useState(
    value === null || Number.isNaN(value) ? "" : (value / 100).toFixed(2),
  );
  return (
    <Field label={label} hint={hint} error={error} htmlFor={id}>
      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 left-3 grid place-items-center font-mono text-xs text-muted-foreground">
          {currency}
        </span>
        <Input
          id={id}
          inputMode="decimal"
          value={text}
          placeholder={nullable ? "None" : "0.00"}
          onChange={(event) => {
            const next = event.target.value;
            setText(next);
            if (next.trim() === "") onChange(null);
            else if (/^\d{1,7}(\.\d{1,2})?$/.test(next.trim()))
              onChange(Math.round(Number(next.trim()) * 100));
            else onChange(Number.NaN);
          }}
          onBlur={onBlur}
          aria-invalid={error ? true : undefined}
          className="bg-card pl-12 font-mono"
        />
      </div>
    </Field>
  );
}

/** Basis points edited as a percentage ("8.25" ↔ 825). */
function PercentBpsField({ name, label, hint }: { name: string; label: string; hint?: string }) {
  const id = useId();
  const { control } = useFormContext();
  const error = useFieldError(name);
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <Field label={label} hint={hint} error={error} htmlFor={id}>
          <div className="relative">
            <Input
              id={id}
              inputMode="decimal"
              defaultValue={typeof field.value === "number" ? String(field.value / 100) : ""}
              onChange={(event) => {
                const text = event.target.value.trim();
                field.onChange(
                  /^\d{1,3}(\.\d{1,2})?$/.test(text) ? Math.round(Number(text) * 100) : Number.NaN,
                );
              }}
              onBlur={field.onBlur}
              aria-invalid={error ? true : undefined}
              className="bg-card pr-8 font-mono"
            />
            <span className="pointer-events-none absolute inset-y-0 right-3 grid place-items-center font-mono text-xs text-muted-foreground">
              %
            </span>
          </div>
        </Field>
      )}
    />
  );
}

/** Country codes as "US, CA, GB". Empty → `undefined` when optional. */
function CountriesField({
  name,
  label,
  hint,
  optional = false,
}: {
  name: string;
  label: string;
  hint?: string;
  optional?: boolean;
}) {
  const id = useId();
  const { control } = useFormContext();
  const error = useFieldError(name);
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <Field label={label} hint={hint} error={error} htmlFor={id}>
          <Input
            id={id}
            defaultValue={Array.isArray(field.value) ? (field.value as string[]).join(", ") : ""}
            onChange={(event) => {
              const codes = event.target.value
                .split(/[\s,]+/)
                .map((code) => code.trim().toUpperCase())
                .filter(Boolean);
              field.onChange(codes.length === 0 && optional ? undefined : codes);
            }}
            onBlur={field.onBlur}
            placeholder="US, CA, GB"
            aria-invalid={error ? true : undefined}
            className="bg-card font-mono uppercase"
          />
        </Field>
      )}
    />
  );
}

function CheckboxList<T extends string>({
  name,
  label,
  options,
}: {
  name: string;
  label: string;
  options: ReadonlyArray<{ value: T; label: string }>;
}) {
  const { control } = useFormContext();
  const error = useFieldError(name);
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => {
        const values: T[] = Array.isArray(field.value) ? (field.value as T[]) : [];
        return (
          <fieldset className="space-y-1">
            <legend className="mb-1 text-xs font-medium">{label}</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {options.map((option) => (
                <label key={option.value} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={values.includes(option.value)}
                    onChange={(event) =>
                      field.onChange(
                        event.target.checked
                          ? [...values, option.value]
                          : values.filter((entry) => entry !== option.value),
                      )
                    }
                    className="size-4 accent-[var(--foreground)]"
                  />
                  {option.label}
                </label>
              ))}
            </div>
            {error ? <p className="text-xs text-destructive">{error}</p> : null}
          </fieldset>
        );
      }}
    />
  );
}

// -----------------------------------------------------------------------------
// Sections
// -----------------------------------------------------------------------------

const PAYMENT_METHOD_LABELS: Record<(typeof PAYMENT_METHODS)[number], string> = {
  visa: "Visa",
  mastercard: "Mastercard",
  amex: "Amex",
  "apple-pay": "Apple Pay",
  "google-pay": "Google Pay",
  paypal: "PayPal",
};

function SocialLinks() {
  const { control } = useFormContext();
  const { fields, append, remove } = useFieldArray({ control, name: "socialLinks" });
  const error = useFieldError("socialLinks");
  return (
    <fieldset className="space-y-2">
      <legend className="text-xs font-medium">Social links</legend>
      {fields.map((field, index) => (
        <div key={field.id} className="grid gap-2 sm:grid-cols-[10rem_1fr_auto] sm:items-end">
          <SelectField
            name={`socialLinks.${index}.platform`}
            label="Platform"
            options={SOCIAL_PLATFORMS.map((platform) => ({
              value: platform,
              label: SOCIAL_LABELS[platform],
            }))}
          />
          <TextField name={`socialLinks.${index}.url`} label="Link" placeholder="https://" />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => remove(index)}
            aria-label={`Remove social link ${index + 1}`}
            className="mb-1"
          >
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
      ))}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={fields.length >= SOCIAL_PLATFORMS.length}
        onClick={() => append({ platform: "instagram", url: "" })}
      >
        <Plus aria-hidden="true" data-icon="inline-start" /> Add social link
      </Button>
    </fieldset>
  );
}

export function GeneralSettingsForm({
  initial,
  media: initialMedia,
  cloudinaryEnabled,
}: {
  initial: SettingValue<"store">;
  media: Record<string, MediaItem>;
  cloudinaryEnabled: boolean;
}) {
  const [media, setMedia] = useState(initialMedia);
  const mediaProps = {
    media,
    onMedia: (item: MediaItem) => setMedia((map) => ({ ...map, [item.id]: item })),
    cloudinaryEnabled,
    folder: "branding",
  };
  return (
    <SettingsForm settingKey="store" initial={initial}>
      <div className="grid gap-4 xl:grid-cols-2">
        <EditorSection title="Store">
          <TextField name="name" label="Store name" maxLength={60} />
          <TextField
            name="legalName"
            label="Legal name"
            hint="Shown in the footer copyright line."
          />
          <TextAreaField
            name="description"
            label="Description"
            rows={3}
            maxLength={300}
            hint="A short summary of the store."
          />
          <CheckboxField
            name="demoMode"
            label="Demo store"
            description="Shows a notice that orders aren't fulfilled."
          />
        </EditorSection>
        <EditorSection title="Contact">
          <TextField
            name="supportEmail"
            label="Contact email"
            type="email"
            hint="Public: shown on the contact page."
          />
          <TextField
            name="notificationEmail"
            label="Notification email"
            type="email"
            hint="Private: where order and system notifications go. Never shown on the store."
          />
          <SocialLinks />
        </EditorSection>
        <EditorSection title="Logo and favicon">
          <MediaField
            name="logoMediaId"
            label="Logo"
            hint="Transparent PNG or SVG works best. Leave empty for the built-in wordmark."
            {...mediaProps}
          />
          <MediaField
            name="faviconMediaId"
            label="Favicon"
            hint="Square image, at least 64×64."
            {...mediaProps}
          />
        </EditorSection>
        <EditorSection title="Payment badges">
          <CheckboxList
            name="acceptedPayments"
            label="Shown in the footer"
            options={PAYMENT_METHODS.map((method) => ({
              value: method,
              label: PAYMENT_METHOD_LABELS[method],
            }))}
          />
        </EditorSection>
      </div>
    </SettingsForm>
  );
}

export function SeoSettingsForm({
  initial,
  media: initialMedia,
  cloudinaryEnabled,
}: {
  initial: SettingValue<"seo">;
  media: Record<string, MediaItem>;
  cloudinaryEnabled: boolean;
}) {
  const [media, setMedia] = useState(initialMedia);
  return (
    <SettingsForm settingKey="seo" initial={initial}>
      <EditorSection
        title="Search and sharing defaults"
        description="Used where a page has no title, description, or image of its own."
      >
        <TextField
          name="titleTemplate"
          label="Title template"
          hint={`%s is replaced by the page title, e.g. “%s | ${BRAND.name}”.`}
        />
        <TextField name="defaultTitle" label="Default title" maxLength={70} />
        <TextAreaField
          name="defaultDescription"
          label="Default description"
          rows={3}
          maxLength={170}
        />
        <LinesField name="keywords" label="Keywords" hint="One per line, up to 15." />
        <MediaField
          name="ogImageMediaId"
          label="Sharing image"
          hint="1200×630 works best. Leave empty for the generated card."
          media={media}
          onMedia={(item) => setMedia((map) => ({ ...map, [item.id]: item }))}
          cloudinaryEnabled={cloudinaryEnabled}
          folder="branding"
        />
      </EditorSection>
    </SettingsForm>
  );
}

function ShippingMethods({ currency }: { currency: string }) {
  const { control } = useFormContext();
  const { fields, append, remove } = useFieldArray({ control, name: "methods" });
  return (
    <ol className="space-y-3" aria-label="Shipping methods">
      {fields.map((field, index) => (
        <li key={field.id} className="space-y-3 border border-border bg-background p-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">Method {index + 1}</span>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={fields.length === 1}
              onClick={() => remove(index)}
              aria-label={`Remove shipping method ${index + 1}`}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField name={`methods.${index}.name`} label="Name" />
            <TextField
              name={`methods.${index}.code`}
              label="Code"
              hint="Lowercase, e.g. standard. Keep it stable."
            />
            <TextField name={`methods.${index}.description`} label="Description (optional)" />
            <MinorMoneyField name={`methods.${index}.price`} label="Fee" currency={currency} />
            <NumberField name={`methods.${index}.minDays`} label="Min days" min={0} />
            <NumberField name={`methods.${index}.maxDays`} label="Max days" min={0} />
          </div>
          <CountriesField
            name={`methods.${index}.countries`}
            label="Countries (optional)"
            hint="Leave empty to offer it everywhere you ship."
            optional
          />
        </li>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() =>
          append({ code: "", name: "", description: "", price: 0, minDays: 1, maxDays: 5 })
        }
      >
        <Plus aria-hidden="true" data-icon="inline-start" /> Add method
      </Button>
    </ol>
  );
}

function FreeMethodSelect() {
  const id = useId();
  const { control, register } = useFormContext();
  const methods = (useWatch({ control, name: "methods" }) ?? []) as Array<{
    code: string;
    name: string;
  }>;
  const error = useFieldError("freeShippingMethodCode");
  return (
    <Field
      label="Method made free"
      hint="By the threshold or a free-shipping code."
      error={error}
      htmlFor={id}
    >
      <select id={id} {...register("freeShippingMethodCode")} className={selectClass}>
        {methods.map((method, index) => (
          <option key={`${method.code}-${index}`} value={method.code}>
            {method.name || method.code || `Method ${index + 1}`}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function ShippingSettingsForm({ initial }: { initial: SettingValue<"shipping"> }) {
  return (
    <SettingsForm settingKey="shipping" initial={initial}>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <EditorSection title="Methods and fees">
          <ShippingMethods currency={initial.currency} />
        </EditorSection>
        <div className="space-y-4">
          <EditorSection title="Where you ship">
            <CountriesField name="allowedCountries" label="Shipping countries" />
          </EditorSection>
          <EditorSection title="Free shipping">
            <MinorMoneyField
              name="freeShippingThreshold"
              label="Free over (optional)"
              hint="Bag total after discounts. Leave empty to turn off."
              currency={initial.currency}
              nullable
            />
            <FreeMethodSelect />
          </EditorSection>
        </div>
      </div>
    </SettingsForm>
  );
}

function TaxRates() {
  const { control } = useFormContext();
  const { fields, append, remove } = useFieldArray({ control, name: "rates" });
  return (
    <div className="space-y-2">
      {fields.length === 0 ? (
        <p className="text-xs text-muted-foreground">No destination-specific rates.</p>
      ) : (
        <ol className="space-y-2" aria-label="Destination rates">
          {fields.map((field, index) => (
            <li
              key={field.id}
              className="grid gap-2 border border-border bg-background p-2 sm:grid-cols-[6rem_8rem_1fr_auto] sm:items-end"
            >
              <TextField name={`rates.${index}.country`} label="Country" placeholder="US" />
              <TextField
                name={`rates.${index}.region`}
                label="Region (optional)"
                placeholder="NY"
              />
              <PercentBpsField name={`rates.${index}.rateBps`} label="Rate" />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => remove(index)}
                aria-label={`Remove rate ${index + 1}`}
                className="mb-1"
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ol>
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => append({ country: "", region: "", rateBps: 0 })}
      >
        <Plus aria-hidden="true" data-icon="inline-start" /> Add rate
      </Button>
    </div>
  );
}

export function TaxSettingsForm({ initial }: { initial: SettingValue<"tax"> }) {
  return (
    <SettingsForm settingKey="tax" initial={initial}>
      <div className="grid gap-4 xl:grid-cols-2">
        <EditorSection
          title="Tax"
          description="Added on top of prices at checkout. Check your obligations with an accountant or tax service."
        >
          <CheckboxField name="enabled" label="Charge tax" />
          <TextField name="label" label="Label at checkout" placeholder="Sales tax" />
          <PercentBpsField
            name="rateBps"
            label="Default rate"
            hint="Used when no destination rate matches."
          />
          <CheckboxField name="applyToShipping" label="Also tax shipping" />
        </EditorSection>
        <EditorSection
          title="Rates by destination"
          description="A region match beats a country-wide one."
        >
          <TaxRates />
        </EditorSection>
      </div>
    </SettingsForm>
  );
}

const PROVIDER_LABEL = {
  STRIPE: "Stripe (cards, Apple Pay, Google Pay)",
  PAYPAL: "PayPal",
} as const;

export function PaymentsSettingsForm({
  initial,
  keys,
}: {
  initial: SettingValue<"payments">;
  keys: PaymentKeyStatus;
}) {
  return (
    <SettingsForm settingKey="payments" initial={initial}>
      <EditorSection
        title="Payment gateways"
        description="Turn providers on or off at checkout. API keys are set as server environment variables and are never entered or stored here."
      >
        <CheckboxList
          name="providers"
          label="Offer at checkout"
          options={CHECKOUT_PAYMENT_PROVIDERS.map((provider) => ({
            value: provider,
            label: PROVIDER_LABEL[provider],
          }))}
        />
        <ul className="space-y-2" aria-label="Gateway keys">
          {CHECKOUT_PAYMENT_PROVIDERS.map((provider) => {
            const status = keys[provider];
            return (
              <li
                key={provider}
                className="flex items-start gap-2 border border-border p-3 text-sm"
              >
                {status.configured ? (
                  <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 text-success" />
                ) : (
                  <CircleAlert aria-hidden="true" className="mt-0.5 size-4 text-highlight" />
                )}
                <span>
                  <span className="font-medium">{PROVIDER_LABEL[provider]}: </span>
                  {status.configured
                    ? "keys configured on the server."
                    : `not configured. Set ${status.missing.join(", ")} on the server.`}
                </span>
              </li>
            );
          })}
        </ul>
      </EditorSection>
    </SettingsForm>
  );
}

export function InventorySettingsForm({ initial }: { initial: SettingValue<"inventory"> }) {
  const router = useRouter();
  return (
    <div className="space-y-4">
      <SettingsForm settingKey="inventory" initial={initial}>
        <EditorSection title="Low-stock alerts">
          <NumberField
            name="defaultLowStockThreshold"
            label="Default alert level"
            min={0}
            max={10_000}
            hint="New variants start with this. Each variant's level can be changed in Inventory."
          />
        </EditorSection>
      </SettingsForm>
      <EditorSection
        title="Apply to every variant"
        description="Overwrites each variant's own alert level with the saved default."
      >
        <ConfirmDialog
          trigger={
            <Button variant="outline" size="sm">
              Apply {initial.defaultLowStockThreshold} to all variants
            </Button>
          }
          title="Overwrite every variant's alert level?"
          description={`Every variant's low-stock alert becomes ${initial.defaultLowStockThreshold}. Stock itself doesn't change.`}
          confirmLabel="Apply"
          onConfirm={async () => {
            const result = await applyDefaultThresholdAction({ confirm: true });
            if (!result.ok) {
              toast.error(result.error);
              return false;
            }
            toast.success(`Updated ${result.data.variants} variants`);
            router.refresh();
          }}
        />
      </EditorSection>
    </div>
  );
}

export function ReviewSettingsForm({ initial }: { initial: SettingValue<"reviews"> }) {
  return (
    <SettingsForm settingKey="reviews" initial={initial}>
      <EditorSection title="Reviews">
        <CheckboxField
          name="acceptReviews"
          label="Accept new reviews"
          description="When off, new reviews are refused."
        />
        <CheckboxField
          name="autoPublishVerified"
          label="Publish verified reviews straight away"
          description="Every review comes from a buyer's single-use invitation link. When off, each waits for moderation."
        />
        <CheckboxField
          name="showOnProductPages"
          label="Show ratings and reviews on product pages"
        />
      </EditorSection>
      <EditorSection title="Review invitations">
        <CheckboxField
          name="sendInvitations"
          label="Email a review invitation after delivery"
          description="Once per order, only if it wasn't returned and hasn't been reviewed yet."
        />
        <NumberField
          name="invitationDelayDays"
          label="Days after delivery"
          min={0}
          max={60}
          suffix="days"
          className="max-w-48"
        />
        <NumberField
          name="invitationExpiryDays"
          label="Review links expire after"
          min={7}
          max={365}
          suffix="days"
          className="max-w-48"
        />
      </EditorSection>
    </SettingsForm>
  );
}

export function NewsletterSettingsForm({ initial }: { initial: SettingValue<"newsletter"> }) {
  return (
    <SettingsForm settingKey="newsletter" initial={initial}>
      <EditorSection title="Newsletter">
        <CheckboxField
          name="doubleOptIn"
          label="Double opt-in"
          description="New subscribers confirm by email before they're added. Recommended, and required in many countries. When off, a signup with the consent box ticked is added straight away."
        />
      </EditorSection>
    </SettingsForm>
  );
}

/** Store currency: a separate, confirmed action because prices are stored in it. */
export function CurrencyCard({
  current,
  productCount,
  pendingOrders,
}: {
  current: string;
  productCount: number;
  pendingOrders: number;
}) {
  const router = useRouter();
  const id = useId();
  const [currency, setCurrency] = useState(current);
  return (
    <EditorSection
      title="Currency"
      description="Prices, shipping fees, and fixed-amount codes are all in this currency."
    >
      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1.5">
          <label htmlFor={id} className="block text-xs font-medium">
            Store currency
          </label>
          <select
            id={id}
            value={currency}
            onChange={(event) => setCurrency(event.target.value)}
            className={`${selectClass} w-40`}
          >
            {SUPPORTED_CURRENCIES.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </div>
        <ConfirmDialog
          trigger={
            <Button variant="outline" disabled={currency === current || pendingOrders > 0}>
              Change to {currency}
            </Button>
          }
          title={`Switch the store to ${currency}?`}
          description={
            <>
              <p>
                Prices are <strong>not converted</strong>: a {current} 38.00 tee becomes {currency}{" "}
                38.00. {productCount} product{productCount === 1 ? "" : "s"}, shipping fees, and
                fixed-amount codes switch currency.
              </p>
              <p>Review your prices afterwards.</p>
            </>
          }
          confirmLabel={`Switch to ${currency}`}
          destructive
          onConfirm={async () => {
            const result = await changeCurrencyAction({ currency, confirm: true });
            if (!result.ok) {
              toast.error(result.error);
              return false;
            }
            toast.success(`The store now sells in ${result.data.to}`);
            router.refresh();
          }}
        />
      </div>
      {pendingOrders > 0 ? (
        <p className="text-xs text-highlight">
          {pendingOrders} checkout{pendingOrders === 1 ? " is" : "s are"} waiting for payment, so
          the currency can&apos;t change right now.
        </p>
      ) : null}
    </EditorSection>
  );
}
