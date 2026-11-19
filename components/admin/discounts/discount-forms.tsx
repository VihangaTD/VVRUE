"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Shuffle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";

import { BRAND } from "@/lib/brand";
import { applyServerErrors } from "@/components/admin/content/document-workflow";
import {
  CheckboxField,
  EditorSection,
  MoneyField,
  NumberField,
  SelectField,
  TextAreaField,
  TextField,
} from "@/components/admin/form/fields";
import {
  CollectionChecklist,
  DateTimeField,
  ProductPicker,
  type PickerCollection,
  type PickerProduct,
} from "@/components/admin/form/pickers";
import { Button } from "@/components/ui/button";
import { saveCampaignAction, saveDiscountCodeAction } from "@/lib/actions/admin-discounts";
import { slugifyValue } from "@/lib/catalog/query";
import {
  campaignInputSchema,
  discountCodeInputSchema,
  type CampaignData,
  type CampaignInput,
  type DiscountCodeData,
  type DiscountCodeInput,
} from "@/lib/validations/discounts";

type Targets = { products: PickerProduct[]; collections: PickerCollection[] };

function useLeaveWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
}

function SaveBar({ busy, label }: { busy: boolean; label: string }) {
  return (
    <div className="sticky bottom-0 z-20 -mx-4 flex justify-end gap-2 border-t border-border bg-background/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md sm:-mx-6 sm:px-6">
      <Button type="submit" disabled={busy}>
        {busy ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
        {label}
      </Button>
    </div>
  );
}

function randomCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return `${BRAND.discountCodePrefix}-${Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("")}`;
}

/** Create or edit a discount code. Validated with the same schema the server uses. */
export function DiscountCodeForm({
  id,
  initial,
  currency,
  targets,
  usageCount = 0,
}: {
  id: string | null;
  initial: DiscountCodeInput;
  currency: string;
  targets: Targets;
  usageCount?: number;
}) {
  const router = useRouter();
  const form = useForm<DiscountCodeInput, unknown, DiscountCodeData>({
    resolver: zodResolver(discountCodeInputSchema),
    defaultValues: initial,
    mode: "onBlur",
  });
  const [type, appliesTo] = useWatch({ control: form.control, name: ["type", "appliesTo"] });
  useLeaveWarning(form.formState.isDirty);

  const submit = form.handleSubmit(async () => {
    const result = await saveDiscountCodeAction({ id, data: form.getValues() });
    if (!result.ok) {
      applyServerErrors(form, result, "data.");
      toast.error(result.error);
      return;
    }
    toast.success(result.data.created ? `Created ${result.data.code}` : "Saved");
    form.reset(form.getValues());
    if (result.data.created) router.push(`/admin/discounts/codes/${result.data.id}`);
    else router.refresh();
  });

  return (
    <FormProvider {...form}>
      <form noValidate onSubmit={(event) => void submit(event)} className="space-y-4">
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="min-w-0 space-y-4">
            <EditorSection title="Code">
              <div className="flex items-end gap-2">
                <TextField
                  name="code"
                  label="Code"
                  className="flex-1"
                  autoComplete="off"
                  hint="Shoppers type this at checkout. Letters and numbers; not case-sensitive."
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="Generate a random code"
                  className="mb-6"
                  onClick={() => form.setValue("code", randomCode(), { shouldDirty: true })}
                >
                  <Shuffle aria-hidden="true" />
                </Button>
              </div>
              <TextAreaField
                name="description"
                label="Internal note (optional)"
                rows={2}
                maxLength={200}
              />
            </EditorSection>
            <EditorSection title="Value">
              <SelectField
                name="type"
                label="Type"
                options={[
                  { value: "PERCENTAGE", label: "Percentage off" },
                  { value: "FIXED_AMOUNT", label: "Fixed amount off" },
                  { value: "FREE_SHIPPING", label: "Free standard shipping" },
                ]}
              />
              {type === "PERCENTAGE" ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <NumberField name="percent" label="Percentage off" suffix="%" min={1} max={100} />
                  <MoneyField
                    name="maxDiscountAmount"
                    label="Maximum discount (optional)"
                    currency={currency}
                    placeholder="No cap"
                    hint="Caps the code's total reduction."
                  />
                </div>
              ) : null}
              {type === "FIXED_AMOUNT" ? (
                <MoneyField
                  name="amount"
                  label="Amount off the order"
                  currency={currency}
                  hint="Never more than the eligible items cost."
                />
              ) : null}
            </EditorSection>
            <EditorSection title="Applies to">
              <SelectField
                name="appliesTo"
                label="What it reduces"
                options={[
                  { value: "ORDER", label: "The whole order" },
                  { value: "PRODUCTS", label: "Specific products" },
                  { value: "COLLECTIONS", label: "Specific collections" },
                ]}
              />
              {appliesTo === "PRODUCTS" ? (
                <ProductPicker
                  name="productIds"
                  label="Products"
                  known={targets.products}
                  max={200}
                />
              ) : null}
              {appliesTo === "COLLECTIONS" ? (
                <CollectionChecklist
                  name="collectionIds"
                  label="Collections"
                  collections={targets.collections}
                />
              ) : null}
              <CheckboxField
                name="excludeSaleItems"
                label="Exclude items already on sale"
                description="Reduced items neither count towards the code nor get it."
              />
            </EditorSection>
          </div>
          <div className="min-w-0 space-y-4">
            <EditorSection title="Status">
              <CheckboxField
                name="isActive"
                label="Enabled"
                description="Disabled codes are rejected at checkout."
              />
              <DateTimeField name="startsAt" label="Starts (optional)" />
              <DateTimeField name="endsAt" label="Ends (optional)" />
            </EditorSection>
            <EditorSection title="Requirements and limits">
              <MoneyField
                name="minimumSubtotal"
                label="Minimum spend (optional)"
                currency={currency}
                placeholder="None"
                hint="Bag total after automatic sales."
              />
              <NumberField
                name="usageLimit"
                label="Total uses (optional)"
                min={Math.max(1, usageCount)}
                hint={
                  usageCount ? `Used ${usageCount} times so far.` : "Leave empty for unlimited."
                }
              />
              <NumberField
                name="perCustomerLimit"
                label="Uses per customer email (optional)"
                min={1}
              />
              <CheckboxField
                name="firstOrderOnly"
                label="First order only"
                description="Checked against the checkout email when the order is placed: refused if that email has an earlier paid order."
              />
            </EditorSection>
          </div>
        </div>
        <SaveBar busy={form.formState.isSubmitting} label={id ? "Save code" : "Create code"} />
      </form>
    </FormProvider>
  );
}

/** Create or edit an automatic sale. */
export function CampaignForm({
  id,
  initial,
  currency,
  targets,
}: {
  id: string | null;
  initial: CampaignInput;
  currency: string;
  targets: Targets;
}) {
  const router = useRouter();
  const form = useForm<CampaignInput, unknown, CampaignData>({
    resolver: zodResolver(campaignInputSchema),
    defaultValues: initial,
    mode: "onBlur",
  });
  const [type, appliesTo] = useWatch({ control: form.control, name: ["type", "appliesTo"] });
  useLeaveWarning(form.formState.isDirty);

  const submit = form.handleSubmit(async () => {
    const result = await saveCampaignAction({ id, data: form.getValues() });
    if (!result.ok) {
      applyServerErrors(form, result, "data.");
      toast.error(result.error);
      return;
    }
    toast.success(
      `${result.data.created ? "Created" : "Saved"} ${result.data.name}: ${result.data.productCount} products`,
    );
    form.reset(form.getValues());
    if (result.data.created) router.push(`/admin/discounts/sales/${result.data.id}`);
    else router.refresh();
  });

  return (
    <FormProvider {...form}>
      <form noValidate onSubmit={(event) => void submit(event)} className="space-y-4">
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="min-w-0 space-y-4">
            <EditorSection title="Sale">
              <TextField
                name="name"
                label="Name"
                onChange={(event) => {
                  form.setValue("name", event.target.value, { shouldDirty: true });
                  if (!id && !form.getFieldState("slug").isDirty) {
                    form.setValue("slug", slugifyValue(event.target.value));
                  }
                }}
              />
              <TextField
                name="slug"
                label="Internal name"
                hint="Lowercase with hyphens, e.g. autumn-sale."
              />
              <TextAreaField name="description" label="Note (optional)" rows={2} maxLength={300} />
            </EditorSection>
            <EditorSection title="Value">
              <SelectField
                name="type"
                label="Type"
                options={[
                  { value: "PERCENTAGE", label: "Percentage off each item" },
                  { value: "FIXED_AMOUNT", label: "Fixed amount off each item" },
                ]}
              />
              {type === "PERCENTAGE" ? (
                <NumberField name="percent" label="Percentage off" suffix="%" min={1} max={90} />
              ) : (
                <MoneyField name="amount" label="Amount off each item" currency={currency} />
              )}
              <p className="text-xs text-muted-foreground">
                The original price is shown struck through on product cards and pages.
              </p>
            </EditorSection>
            <EditorSection title="Products">
              <SelectField
                name="appliesTo"
                label="Covers"
                options={[
                  { value: "ALL", label: "Every product" },
                  { value: "COLLECTIONS", label: "Products in collections" },
                  { value: "PRODUCTS", label: "Specific products" },
                ]}
              />
              {appliesTo === "COLLECTIONS" ? (
                <CollectionChecklist
                  name="collectionIds"
                  label="Collections"
                  hint="Products added to these collections later join the sale automatically."
                  collections={targets.collections}
                />
              ) : null}
              {appliesTo === "PRODUCTS" ? (
                <ProductPicker
                  name="productIds"
                  label="Products"
                  known={targets.products}
                  max={200}
                />
              ) : null}
            </EditorSection>
          </div>
          <div className="min-w-0 space-y-4">
            <EditorSection title="Schedule">
              <CheckboxField name="isActive" label="Enabled" />
              <DateTimeField name="startsAt" label="Starts" />
              <DateTimeField name="endsAt" label="Ends (optional)" />
            </EditorSection>
            <EditorSection title="Overlaps">
              <NumberField
                name="priority"
                label="Priority"
                min={0}
                max={999}
                hint="When sales overlap, the highest priority wins. Sales set on a product page use 1000."
              />
            </EditorSection>
          </div>
        </div>
        <SaveBar busy={form.formState.isSubmitting} label={id ? "Save sale" : "Create sale"} />
      </form>
    </FormProvider>
  );
}
