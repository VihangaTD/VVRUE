"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { FormProvider, useForm, useFormContext, useWatch, type FieldPath } from "react-hook-form";
import { toast } from "sonner";

import {
  CheckboxField,
  EditorSection,
  Field,
  MoneyField,
  selectClass,
  TextAreaField,
  TextField,
  useFieldError,
} from "@/components/admin/products/editor/fields";
import { GallerySection } from "@/components/admin/products/editor/gallery-section";
import { VariantsSection } from "@/components/admin/products/editor/variants-section";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BRAND } from "@/lib/brand";
import { saveProductAction } from "@/lib/actions/admin-products";
import { env } from "@/lib/env";
import { slugifyValue } from "@/lib/catalog/query";
import type { MediaItem } from "@/lib/services/media";
import {
  FIT_TYPES,
  PRODUCT_STATUSES,
  productInputSchema,
  type ProductData,
  type ProductInput,
} from "@/lib/validations/product";

export type EditorOptions = {
  categories: Array<{ id: string; name: string; isActive: boolean }>;
  collections: Array<{ id: string; name: string; isActive: boolean }>;
  sizeGuides: Array<{ id: string; name: string }>;
  currency: string;
  /** Settings → Inventory: alert level given to new variants. */
  defaultLowStockThreshold: number;
};

const FIT_LABEL: Record<(typeof FIT_TYPES)[number], string> = {
  OVERSIZED: "Oversized",
  BOXY: "Boxy",
  RELAXED: "Relaxed",
  REGULAR: "Regular",
  SLIM: "Slim",
  CROPPED: "Cropped",
};

const STATUS_HELP = {
  DRAFT: "Hidden from the store. Use preview to check it.",
  PUBLISHED: "Live in the store and search.",
  ARCHIVED: "Off sale and hidden. Order history is kept.",
} as const;

/** ISO (UTC) <-> the admin's local `datetime-local` value. */
function toLocalInput(iso: string) {
  if (!iso) return "";
  const date = new Date(iso);
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}
function fromLocalInput(local: string) {
  return local ? new Date(local).toISOString() : "";
}

function TagsField() {
  const id = useId();
  const { control, setValue } = useFormContext<ProductInput>();
  const tags = useWatch({ control, name: "tags" }) ?? [];
  const [draft, setDraft] = useState("");
  const error = useFieldError("tags");
  const add = () => {
    const tag = draft.trim().toLowerCase();
    if (!tag || tags.includes(tag) || tags.length >= 20) return setDraft("");
    setValue("tags", [...tags, tag], { shouldDirty: true, shouldValidate: true });
    setDraft("");
  };
  return (
    <Field
      label="Tags"
      htmlFor={id}
      error={error}
      hint="Used by search and filters. Press Enter to add."
    >
      <div className="flex flex-wrap gap-1.5">
        {tags.map((tag) => (
          <span
            key={tag}
            className="inline-flex items-center gap-1 border border-border bg-background px-2 py-0.5 text-xs"
          >
            {tag}
            <button
              type="button"
              onClick={() =>
                setValue(
                  "tags",
                  tags.filter((entry) => entry !== tag),
                  { shouldDirty: true },
                )
              }
              aria-label={`Remove tag ${tag}`}
              className="text-muted-foreground hover:text-foreground"
            >
              <X aria-hidden="true" className="size-3" />
            </button>
          </span>
        ))}
      </div>
      <Input
        id={id}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === ",") {
            event.preventDefault();
            add();
          }
        }}
        onBlur={add}
        placeholder="e.g. heavyweight"
        className="bg-card"
      />
    </Field>
  );
}

function SaleField({ currency }: { currency: string }) {
  const { control, setValue, register } = useFormContext<ProductInput>();
  const sale = useWatch({ control, name: "sale" });
  const startId = useId();
  const endId = useId();
  const startError = useFieldError("sale.startsAt");
  const endError = useFieldError("sale.endsAt");
  return (
    <div className="space-y-3">
      <label className="flex cursor-pointer items-center gap-3 text-sm">
        <input
          type="checkbox"
          checked={sale !== null}
          onChange={(event) =>
            setValue(
              "sale",
              event.target.checked
                ? { price: "", startsAt: new Date().toISOString(), endsAt: "" }
                : null,
              {
                shouldDirty: true,
                shouldValidate: false,
              },
            )
          }
          className="size-4 accent-[var(--foreground)]"
        />
        Schedule a sale price
      </label>
      {sale ? (
        <div className="grid gap-3 border-l-2 border-highlight pl-3">
          <MoneyField
            name="sale.price"
            label="Sale price"
            currency={currency}
            hint="Applies to every variant (same amount off)."
          />
          <Field label="Starts" htmlFor={startId} error={startError}>
            <Input
              id={startId}
              type="datetime-local"
              value={toLocalInput(sale.startsAt)}
              onChange={(event) =>
                setValue("sale.startsAt", fromLocalInput(event.target.value), { shouldDirty: true })
              }
              className="bg-card"
            />
          </Field>
          <Field label="Ends (optional)" htmlFor={endId} error={endError}>
            <Input
              id={endId}
              type="datetime-local"
              value={toLocalInput(sale.endsAt ?? "")}
              onChange={(event) =>
                setValue("sale.endsAt", fromLocalInput(event.target.value), { shouldDirty: true })
              }
              className="bg-card"
            />
          </Field>
          <input type="hidden" {...register("sale.startsAt")} />
        </div>
      ) : null}
    </div>
  );
}

/** The configured public domain, as search results show it. */
const SITE_HOST = new URL(env.NEXT_PUBLIC_SITE_URL).host;

function SeoPreview({ slug }: { slug: string }) {
  const { control } = useFormContext<ProductInput>();
  const [title, description, name, short] = useWatch({
    control,
    name: ["seoTitle", "seoDescription", "name", "shortDescription"],
  });
  return (
    <div className="border border-border bg-background p-3" aria-label="Search result preview">
      <p className="truncate text-xs text-muted-foreground">
        {SITE_HOST} › products › {slug || "…"}
      </p>
      <p className="truncate text-base text-[#1a0dab]">
        {`${title || name || "Product name"} | ${BRAND.name}`}
      </p>
      <p className="line-clamp-2 text-xs text-muted-foreground">
        {description || short || "Short description appears here."}
      </p>
    </div>
  );
}

/**
 * Create/edit form for a product, its variants, stock, images, pricing,
 * merchandising, and SEO. Validated with the same schema the server uses.
 */
export function ProductEditor({
  productId,
  initial,
  options,
  stock = {},
  initialMedia = {},
  cloudinaryEnabled,
}: {
  productId: string | null;
  initial: ProductInput;
  options: EditorOptions;
  stock?: Record<string, { reserved: number; stock: number }>;
  initialMedia?: Record<string, MediaItem>;
  cloudinaryEnabled: boolean;
}) {
  const router = useRouter();
  const [slugTouched, setSlugTouched] = useState(Boolean(productId));
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<ProductInput, unknown, ProductData>({
    resolver: zodResolver(productInputSchema),
    defaultValues: initial,
    mode: "onBlur",
  });
  const { control, register, handleSubmit, setValue, setError, formState, reset } = form;
  const [name, slug, status] = useWatch({ control, name: ["name", "slug", "status"] });

  // Keep the slug in step with the name until it's edited by hand.
  useEffect(() => {
    if (!slugTouched) setValue("slug", slugifyValue(name ?? ""), { shouldValidate: false });
  }, [name, slugTouched, setValue]);

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    if (!formState.isDirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [formState.isDirty]);

  const submit = async (data: ProductData, raw: ProductInput) => {
    setFormError(null);
    const result = await saveProductAction({ id: productId, data: raw });
    if (!result.ok) {
      setFormError(result.error);
      for (const [path, message] of Object.entries(result.fieldErrors ?? {})) {
        setError(path.replace(/^data\./, "") as FieldPath<ProductInput>, {
          type: "server",
          message,
        });
      }
      toast.error(result.error);
      return;
    }
    toast.success(result.data.created ? `Created ${data.name}` : "Saved");
    reset(raw);
    if (result.data.created) router.push(`/admin/products/${result.data.id}/edit`);
    else router.refresh();
  };

  const statusId = useId();
  const categoryId = useId();
  const guideId = useId();
  const fitId = useId();
  const weightId = useId();
  const categoryError = useFieldErrorFrom(form, "categoryId");
  const statusError = useFieldErrorFrom(form, "status");

  return (
    <FormProvider {...form}>
      <form
        noValidate
        onSubmit={(event) =>
          void handleSubmit(
            (data) => submit(data, form.getValues()),
            () => {
              setFormError("Fix the highlighted fields.");
              toast.error("Fix the highlighted fields.");
            },
          )(event)
        }
        className="space-y-4"
        aria-label={productId ? "Edit product" : "New product"}
      >
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="min-w-0 space-y-4">
            <EditorSection title="Basics">
              <TextField name="name" label="Name" placeholder="Oversized Vintage T-Shirt" />
              <TextField
                name="slug"
                label="URL slug"
                hint={`/products/${slug || "…"}`}
                onKeyDown={() => setSlugTouched(true)}
                onPaste={() => setSlugTouched(true)}
              />
              <TextAreaField
                name="shortDescription"
                label="Short description"
                rows={2}
                maxLength={300}
                hint="Shown on product cards and under the title."
              />
              <TextAreaField name="description" label="Description" rows={6} maxLength={5000} />
            </EditorSection>

            <GallerySection initialMedia={initialMedia} cloudinaryEnabled={cloudinaryEnabled} />
            <VariantsSection
              stock={stock}
              currency={options.currency}
              defaultThreshold={options.defaultLowStockThreshold}
            />

            <EditorSection
              title="Fabric & care"
              description="Shown in the product page details and care sections."
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Fit" htmlFor={fitId}>
                  <select id={fitId} {...register("fit")} className={selectClass}>
                    {FIT_TYPES.map((fit) => (
                      <option key={fit} value={fit}>
                        {FIT_LABEL[fit]}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Size guide" htmlFor={guideId}>
                  <select
                    id={guideId}
                    {...register("sizeGuideId", { setValueAs: (value: string) => value || null })}
                    className={selectClass}
                  >
                    <option value="">None</option>
                    {options.sizeGuides.map((guide) => (
                      <option key={guide.id} value={guide.id}>
                        {guide.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <TextField name="material" label="Fabric" placeholder="100% organic cotton" />
                <Field
                  label="Fabric weight (gsm)"
                  htmlFor={weightId}
                  error={useFieldErrorFrom(form, "fabricWeightGsm")}
                >
                  <Input
                    id={weightId}
                    type="number"
                    inputMode="numeric"
                    {...register("fabricWeightGsm", {
                      setValueAs: (value: string) =>
                        value === "" || value === null ? null : Number(value),
                    })}
                    className="bg-card"
                  />
                </Field>
                <TextField
                  name="washFinish"
                  label="Wash / finish"
                  placeholder="Pigment dyed, enzyme washed"
                  className="sm:col-span-2"
                />
                <TextAreaField
                  name="careInstructions"
                  label="Washing instructions"
                  rows={3}
                  maxLength={1000}
                  className="sm:col-span-2"
                />
              </div>
            </EditorSection>

            <EditorSection title="Search engine listing">
              <SeoPreview slug={slug ?? ""} />
              <TextField
                name="seoTitle"
                label="SEO title"
                hint="Up to 70 characters. Defaults to the product name."
                maxLength={70}
              />
              <TextAreaField
                name="seoDescription"
                label="Meta description"
                rows={2}
                maxLength={170}
                hint="Defaults to the short description."
              />
            </EditorSection>
          </div>

          <div className="min-w-0 space-y-4">
            <EditorSection title="Status">
              <Field
                label="Visibility"
                htmlFor={statusId}
                error={statusError}
                hint={STATUS_HELP[status ?? "DRAFT"]}
              >
                <select id={statusId} {...register("status")} className={selectClass}>
                  {PRODUCT_STATUSES.map((value) => (
                    <option key={value} value={value}>
                      {value === "DRAFT"
                        ? "Draft"
                        : value === "PUBLISHED"
                          ? "Published"
                          : "Archived"}
                    </option>
                  ))}
                </select>
              </Field>
            </EditorSection>

            <EditorSection title="Pricing">
              <MoneyField
                name="basePrice"
                label="Base price"
                currency={options.currency}
                hint="Default for every variant."
              />
              <MoneyField
                name="compareAtPrice"
                label="Compare-at price"
                currency={options.currency}
                hint="Optional. Shown struck through."
                placeholder="—"
              />
              <SaleField currency={options.currency} />
            </EditorSection>

            <EditorSection title="Organisation">
              <Field label="Category" htmlFor={categoryId} error={categoryError}>
                <select
                  id={categoryId}
                  {...register("categoryId")}
                  className={selectClass}
                  aria-invalid={categoryError ? true : undefined}
                >
                  <option value="">Choose…</option>
                  {options.categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                      {category.isActive ? "" : " (hidden)"}
                    </option>
                  ))}
                </select>
              </Field>
              <fieldset className="space-y-1">
                <legend className="mb-1 text-xs font-medium">Collections</legend>
                {options.collections.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No collections yet.</p>
                ) : null}
                {options.collections.map((collection) => (
                  <label
                    key={collection.id}
                    className="flex cursor-pointer items-center gap-2 py-0.5 text-sm"
                  >
                    <input
                      type="checkbox"
                      value={collection.id}
                      {...register("collectionIds")}
                      className="size-4 accent-[var(--foreground)]"
                    />
                    {collection.name}
                    {collection.isActive ? (
                      ""
                    ) : (
                      <span className="text-xs text-muted-foreground">(hidden)</span>
                    )}
                  </label>
                ))}
              </fieldset>
              <TagsField />
            </EditorSection>

            <EditorSection title="Merchandising">
              <CheckboxField
                name="isFeatured"
                label="Featured"
                description="Homepage and featured rails."
              />
              <CheckboxField
                name="isNewArrival"
                label="New arrival"
                description="New arrivals page and badges."
              />
              <CheckboxField
                name="isBestSeller"
                label="Best seller"
                description="Shown before sales data exists."
              />
            </EditorSection>
          </div>
        </div>

        <div className="sticky bottom-0 z-20 -mx-4 border-t border-border bg-background/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md sm:-mx-6 sm:px-6">
          <div className="flex flex-wrap items-center justify-end gap-2">
            <p className="mr-auto text-xs" role="status" aria-live="polite">
              {formError ? (
                <span className="text-destructive">{formError}</span>
              ) : formState.isDirty ? (
                <span className="text-highlight">Unsaved changes</span>
              ) : (
                <span className="text-muted-foreground">All changes saved</span>
              )}
            </p>
            {productId ? (
              <Button
                type="button"
                variant="outline"
                disabled={!formState.isDirty || formState.isSubmitting}
                onClick={() => reset(initial)}
              >
                Discard
              </Button>
            ) : null}
            <Button type="submit" disabled={formState.isSubmitting}>
              {formState.isSubmitting ? (
                <Loader2 aria-hidden="true" className="animate-spin" />
              ) : null}
              {productId ? "Save product" : "Create product"}
            </Button>
          </div>
        </div>
      </form>
    </FormProvider>
  );
}

function useFieldErrorFrom(
  form: { formState: { errors: object } },
  name: string,
): string | undefined {
  const error = (form.formState.errors as Record<string, { message?: unknown } | undefined>)[name];
  return typeof error?.message === "string" ? error.message : undefined;
}
