"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowDown, ArrowUp, ChevronDown, Plus, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import { FormProvider, useFieldArray, useForm, useFormContext, useWatch } from "react-hook-form";
import type { z } from "zod";

import {
  DocumentBar,
  useDocumentWorkflow,
  type DocumentStatus,
} from "@/components/admin/content/document-workflow";
import {
  CheckboxField,
  EditorSection,
  NumberField,
  SelectField,
  TextAreaField,
  TextField,
  LinesField,
  selectClass,
  useFieldError,
} from "@/components/admin/form/fields";
import {
  CollectionChecklist,
  DateTimeField,
  MediaField,
  ProductPicker,
  type PickerCollection,
  type PickerProduct,
} from "@/components/admin/form/pickers";
import { BRAND } from "@/lib/brand";
import { Button } from "@/components/ui/button";
import type { HomepageSectionType } from "@/lib/generated/prisma/enums";
import type { MediaItem } from "@/lib/services/media";
import { cn } from "@/lib/utils";
import {
  HOMEPAGE_SECTION_TYPES,
  SECTION_TYPE_INFO,
  homepageDocumentSchema,
  type HomepageDocument,
} from "@/lib/validations/cms";

type DocInput = z.input<typeof homepageDocumentSchema>;
type SectionInput = DocInput["sections"][number];

export type HomepageEditorOptions = {
  collections: Array<PickerCollection & { slug: string }>;
  categories: Array<{ slug: string; name: string; isActive: boolean }>;
  products: PickerProduct[];
  media: Record<string, MediaItem>;
  cloudinaryEnabled: boolean;
};

const THEME_OPTIONS = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

function newSection(type: HomepageSectionType, options: HomepageEditorOptions): SectionInput {
  const base = {
    label: SECTION_TYPE_INFO[type].label,
    isActive: true,
    heading: "",
    subheading: "",
    body: "",
    ctaLabel: "",
    ctaHref: "",
    mediaAssetId: null,
    mobileMediaAssetId: null,
    collectionId: null,
    startsAt: "",
    endsAt: "",
  };
  switch (type) {
    case "HERO":
      return {
        ...base,
        type,
        heading: "New headline",
        settings: { align: "left", theme: "dark", overlay: 35 },
      };
    case "MARQUEE":
      return { ...base, type, settings: { items: [BRAND.name], speedSeconds: 40, rows: 1 } };
    case "FEATURED_PRODUCTS":
      return {
        ...base,
        type,
        heading: "Featured",
        settings: { source: "manual", limit: 8, layout: "rail", productIds: [] },
      };
    case "COLLECTION_SPOTLIGHT":
      return {
        ...base,
        type,
        collectionId: options.collections[0]?.id ?? null,
        settings: { limit: 4, theme: "dark" },
      };
    case "COLLECTION_GRID":
      return {
        ...base,
        type,
        heading: "Collections",
        settings: { collectionIds: options.collections.slice(0, 3).map((entry) => entry.id) },
      };
    case "CATEGORY_GRID":
      return {
        ...base,
        type,
        heading: "Shop by category",
        settings: { categorySlugs: options.categories.slice(0, 3).map((entry) => entry.slug) },
      };
    case "EDITORIAL":
      return {
        ...base,
        type,
        heading: "Our story",
        settings: { layout: "image-left", theme: "light", points: [] },
      };
    case "BANNER":
      return { ...base, type, heading: "Announcement", settings: { theme: "rust" } };
    case "NEWSLETTER":
      return { ...base, type, heading: "Join the list", settings: { source: "homepage" } };
    case "REVIEWS":
      return { ...base, type, heading: "What people say", settings: { limit: 6, minRating: 1 } };
  }
}

function CtaFields({ prefix }: { prefix: string }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <TextField name={`${prefix}.ctaLabel`} label="Button text" placeholder="Shop now" />
      <TextField name={`${prefix}.ctaHref`} label="Button link" placeholder="/shop" />
    </div>
  );
}

function EditorialPoints({ prefix }: { prefix: string }) {
  const { control } = useFormContext();
  const { fields, append, remove } = useFieldArray({ control, name: `${prefix}.settings.points` });
  return (
    <fieldset className="space-y-2">
      <legend className="text-xs font-medium">Principles (up to 4)</legend>
      {fields.map((field, index) => (
        <div
          key={field.id}
          className="grid gap-2 border border-border p-2 sm:grid-cols-[1fr_2fr_auto]"
        >
          <TextField name={`${prefix}.settings.points.${index}.title`} label="Title" />
          <TextAreaField name={`${prefix}.settings.points.${index}.body`} label="Text" rows={2} />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="self-end"
            onClick={() => remove(index)}
            aria-label={`Remove principle ${index + 1}`}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={fields.length >= 4}
        onClick={() => append({ title: "", body: "" })}
      >
        <Plus aria-hidden="true" data-icon="inline-start" /> Add principle
      </Button>
    </fieldset>
  );
}

function SectionFields({
  index,
  type,
  options,
  media,
  onMedia,
}: {
  index: number;
  type: HomepageSectionType;
  options: HomepageEditorOptions;
  media: Record<string, MediaItem>;
  onMedia: (item: MediaItem) => void;
}) {
  const p = `sections.${index}`;
  const { control, register } = useFormContext();
  const source = useWatch({ control, name: `${p}.settings.source` }) as string | undefined;
  const collectionIdId = useId();
  const collectionError = useFieldError(`${p}.collectionId`);
  const mediaProps = { media, onMedia, cloudinaryEnabled: options.cloudinaryEnabled };

  return (
    <div className="space-y-4">
      <TextField name={`${p}.label`} label="Name in this list" hint="Only admins see this." />

      {type === "HERO" ? (
        <>
          <TextField name={`${p}.settings.eyebrow`} label="Small label above the headline" />
          <TextField name={`${p}.heading`} label="Headline" />
          <TextAreaField name={`${p}.subheading`} label="Subtitle" rows={2} maxLength={300} />
          <CtaFields prefix={p} />
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField name={`${p}.settings.secondaryCta.label`} label="Second button text" />
            <TextField name={`${p}.settings.secondaryCta.href`} label="Second button link" />
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <MediaField
              name={`${p}.mediaAssetId`}
              label="Desktop media"
              hint="Landscape image or video."
              allowVideo
              folder="homepage"
              {...mediaProps}
            />
            <MediaField
              name={`${p}.mobileMediaAssetId`}
              label="Mobile media"
              hint="Portrait crop for phones (optional)."
              allowVideo
              folder="homepage"
              {...mediaProps}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <SelectField
              name={`${p}.settings.align`}
              label="Text alignment"
              options={[
                { value: "left", label: "Left" },
                { value: "center", label: "Centre" },
              ]}
            />
            <SelectField name={`${p}.settings.theme`} label="Text colour" options={THEME_OPTIONS} />
            <NumberField
              name={`${p}.settings.overlay`}
              label="Darken media"
              suffix="%"
              min={0}
              max={80}
              hint="Keeps text legible."
            />
          </div>
        </>
      ) : null}

      {type === "MARQUEE" ? (
        <>
          <LinesField name={`${p}.settings.items`} label="Words" hint="One per line, up to 12." />
          <div className="grid gap-3 sm:grid-cols-2">
            <NumberField name={`${p}.settings.speedSeconds`} label="Loop duration" suffix="s" />
            <SelectField
              name={`${p}.settings.rows`}
              label="Rows"
              numeric
              options={[
                { value: 1, label: "One row" },
                { value: 2, label: "Two rows" },
              ]}
            />
          </div>
        </>
      ) : null}

      {type === "FEATURED_PRODUCTS" ? (
        <>
          <TextField name={`${p}.heading`} label="Heading" />
          <TextAreaField name={`${p}.subheading`} label="Subtitle" rows={2} maxLength={300} />
          <CtaFields prefix={p} />
          <div className="grid gap-3 sm:grid-cols-3">
            <SelectField
              name={`${p}.settings.source`}
              label="Products"
              options={[
                { value: "manual", label: "Hand-picked" },
                { value: "newest", label: "Newest" },
                { value: "new-arrivals", label: "New arrivals" },
                { value: "featured", label: "Featured" },
                { value: "best-sellers", label: "Best sellers" },
                { value: "sale", label: "On sale" },
                { value: "collection", label: "From a collection" },
              ]}
            />
            <NumberField name={`${p}.settings.limit`} label="How many" min={1} max={24} />
            <SelectField
              name={`${p}.settings.layout`}
              label="Layout"
              options={[
                { value: "rail", label: "Scrolling rail" },
                { value: "grid", label: "Grid" },
              ]}
            />
          </div>
          {source === "manual" ? (
            <ProductPicker
              name={`${p}.settings.productIds`}
              label="Chosen products"
              hint="Shown in this order. Unpublished products are skipped on the store."
              known={options.products}
            />
          ) : null}
          {source === "collection" ? (
            <SelectField
              name={`${p}.settings.collectionSlug`}
              label="Collection"
              options={[
                { value: "", label: "Choose…" },
                ...options.collections.map((entry) => ({ value: entry.slug, label: entry.name })),
              ]}
            />
          ) : null}
          {source === "best-sellers" ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <NumberField name={`${p}.settings.windowDays`} label="Sales window" suffix="days" />
              <SelectField
                name={`${p}.settings.fallback`}
                label="When sales are thin, fill with"
                options={[
                  { value: "flagged", label: "Best-seller flagged products" },
                  { value: "featured", label: "Featured products" },
                  { value: "newest", label: "Newest products" },
                  { value: "none", label: "Nothing" },
                ]}
              />
            </div>
          ) : null}
        </>
      ) : null}

      {type === "COLLECTION_SPOTLIGHT" ? (
        <>
          <div className="space-y-1.5">
            <label htmlFor={collectionIdId} className="block text-xs font-medium">
              Collection
            </label>
            <select
              id={collectionIdId}
              {...register(`${p}.collectionId`)}
              className={selectClass}
              aria-invalid={collectionError ? true : undefined}
            >
              <option value="">Choose…</option>
              {options.collections.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                  {entry.isActive ? "" : " (hidden)"}
                </option>
              ))}
            </select>
            {collectionError ? <p className="text-xs text-destructive">{collectionError}</p> : null}
          </div>
          <TextField
            name={`${p}.heading`}
            label="Heading"
            hint="Defaults to the collection name."
          />
          <TextField name={`${p}.subheading`} label="Small label" />
          <TextAreaField name={`${p}.body`} label="Story" rows={4} maxLength={2000} />
          <CtaFields prefix={p} />
          <MediaField name={`${p}.mediaAssetId`} label="Image" folder="homepage" {...mediaProps} />
          <div className="grid gap-3 sm:grid-cols-2">
            <NumberField name={`${p}.settings.limit`} label="Products to show" min={0} max={8} />
            <SelectField name={`${p}.settings.theme`} label="Colours" options={THEME_OPTIONS} />
          </div>
        </>
      ) : null}

      {type === "COLLECTION_GRID" ? (
        <>
          <TextField name={`${p}.heading`} label="Heading" />
          <CollectionChecklist
            name={`${p}.settings.collectionIds`}
            label="Featured collections"
            hint="Up to 6, shown in the order you tick them."
            collections={options.collections}
            ordered
          />
        </>
      ) : null}

      {type === "CATEGORY_GRID" ? (
        <>
          <TextField name={`${p}.heading`} label="Heading" />
          <CollectionChecklist
            name={`${p}.settings.categorySlugs`}
            label="Categories"
            hint="Up to 6, shown in the order you tick them."
            collections={options.categories.map((entry) => ({
              id: entry.slug,
              name: entry.name,
              isActive: entry.isActive,
            }))}
            ordered
          />
        </>
      ) : null}

      {type === "EDITORIAL" ? (
        <>
          <TextField name={`${p}.heading`} label="Heading" />
          <TextAreaField name={`${p}.body`} label="Story" rows={6} maxLength={2000} />
          <CtaFields prefix={p} />
          <MediaField name={`${p}.mediaAssetId`} label="Image" folder="homepage" {...mediaProps} />
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField
              name={`${p}.settings.layout`}
              label="Layout"
              options={[
                { value: "image-left", label: "Image left" },
                { value: "image-right", label: "Image right" },
                { value: "full-bleed", label: "Full-bleed image" },
                { value: "statement", label: "Statement (text only)" },
              ]}
            />
            <SelectField name={`${p}.settings.theme`} label="Colours" options={THEME_OPTIONS} />
          </div>
          <EditorialPoints prefix={p} />
        </>
      ) : null}

      {type === "BANNER" ? (
        <>
          <TextField name={`${p}.heading`} label="Heading" />
          <TextAreaField name={`${p}.body`} label="Text" rows={2} maxLength={2000} />
          <CtaFields prefix={p} />
          <SelectField
            name={`${p}.settings.theme`}
            label="Colours"
            options={[...THEME_OPTIONS, { value: "rust", label: "Burnt rust" }]}
          />
        </>
      ) : null}

      {type === "NEWSLETTER" ? (
        <>
          <TextField name={`${p}.heading`} label="Heading" />
          <TextAreaField name={`${p}.body`} label="Pitch" rows={2} maxLength={2000} />
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField name={`${p}.settings.eyebrow`} label="Top-left label" />
            <TextField name={`${p}.settings.badge`} label="Top-right label" />
            <TextField name={`${p}.settings.buttonLabel`} label="Button text" />
            <TextField name={`${p}.settings.finePrint`} label="Small print" />
          </div>
        </>
      ) : null}

      {type === "REVIEWS" ? (
        <>
          <TextField name={`${p}.heading`} label="Heading" />
          <div className="grid gap-3 sm:grid-cols-2">
            <NumberField name={`${p}.settings.limit`} label="Reviews to show" min={1} max={12} />
            <SelectField
              name={`${p}.settings.minRating`}
              label="Lowest rating shown"
              numeric
              options={[1, 2, 3, 4, 5].map((value) => ({
                value,
                label: `${value} star${value === 1 ? "" : "s"}`,
              }))}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Only approved reviews appear. The section is hidden when there are none.
          </p>
        </>
      ) : null}

      <details className="border border-border p-3">
        <summary className="cursor-pointer text-xs font-medium">Schedule (optional)</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <DateTimeField name={`${p}.startsAt`} label="Show from" />
          <DateTimeField name={`${p}.endsAt`} label="Hide after" />
        </div>
      </details>
    </div>
  );
}

function SectionCard({
  index,
  count,
  open,
  onToggle,
  onMove,
  onRemove,
  options,
  media,
  onMedia,
}: {
  index: number;
  count: number;
  open: boolean;
  onToggle: () => void;
  onMove: (to: number) => void;
  onRemove: () => void;
  options: HomepageEditorOptions;
  media: Record<string, MediaItem>;
  onMedia: (item: MediaItem) => void;
}) {
  const { control, formState } = useFormContext<DocInput>();
  const [type, label, isActive] = useWatch({
    control,
    name: [`sections.${index}.type`, `sections.${index}.label`, `sections.${index}.isActive`],
  });
  const bodyId = useId();
  const hasError = Boolean(formState.errors.sections?.[index]);
  return (
    <li
      className={cn(
        "border bg-card/60",
        hasError ? "border-destructive" : "border-border",
        !isActive && "opacity-70",
      )}
    >
      <div className="flex flex-wrap items-center gap-2 p-2 sm:flex-nowrap">
        <span className="w-6 text-center font-mono text-xs text-muted-foreground">{index + 1}</span>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={bodyId}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "size-4 shrink-0 transition-transform motion-reduce:transition-none",
              open && "rotate-180",
            )}
          />
          <span className="truncate text-sm font-medium">{label || "Untitled section"}</span>
          <span className="shrink-0 border border-border px-1 text-[0.75rem] text-muted-foreground">
            {SECTION_TYPE_INFO[type].label}
          </span>
          {hasError ? <span className="text-xs text-destructive">Needs attention</span> : null}
        </button>
        <CheckboxField name={`sections.${index}.isActive`} label="Visible" />
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={index === 0}
          onClick={() => onMove(index - 1)}
          aria-label={`Move ${label || "section"} up`}
        >
          <ArrowUp aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={index === count - 1}
          onClick={() => onMove(index + 1)}
          aria-label={`Move ${label || "section"} down`}
        >
          <ArrowDown aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onRemove}
          aria-label={`Remove ${label || "section"}`}
        >
          <Trash2 aria-hidden="true" />
        </Button>
      </div>
      {open ? (
        <div id={bodyId} className="border-t border-border p-4">
          <SectionFields
            index={index}
            type={type}
            options={options}
            media={media}
            onMedia={onMedia}
          />
        </div>
      ) : null}
    </li>
  );
}

/** Homepage sections: add, reorder, show/hide, and edit each block; then preview and publish. */
export function HomepageEditor({
  value,
  published,
  status,
  options,
}: {
  value: HomepageDocument;
  published: HomepageDocument;
  status: DocumentStatus;
  options: HomepageEditorOptions;
}) {
  const form = useForm<DocInput, unknown, HomepageDocument>({
    resolver: zodResolver(homepageDocumentSchema),
    defaultValues: value,
    mode: "onBlur",
  });
  const { fields, append, remove, move } = useFieldArray({
    control: form.control,
    name: "sections",
    keyName: "key",
  });
  const [media, setMedia] = useState(options.media);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [newType, setNewType] = useState<HomepageSectionType>("FEATURED_PRODUCTS");
  const workflow = useDocumentWorkflow({
    documentKey: "homepage",
    form,
    initial: status,
    previewPath: "/",
  });
  const addId = useId();

  return (
    <FormProvider {...form}>
      <form noValidate onSubmit={(event) => event.preventDefault()} className="space-y-4">
        <EditorSection
          title={`Sections (${fields.length})`}
          description="Shown top to bottom. Hidden and scheduled sections stay in the list."
        >
          {fields.length === 0 ? (
            <p className="border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              No sections. The store shows a simple brand screen until you add some.
            </p>
          ) : (
            <ol className="space-y-2" aria-label="Homepage sections">
              {fields.map((field, index) => (
                <SectionCard
                  key={field.key}
                  index={index}
                  count={fields.length}
                  open={openKey === field.key}
                  onToggle={() =>
                    setOpenKey((current) => (current === field.key ? null : field.key))
                  }
                  onMove={(to) => move(index, to)}
                  onRemove={() => remove(index)}
                  options={options}
                  media={media}
                  onMedia={(item) => setMedia((map) => ({ ...map, [item.id]: item }))}
                />
              ))}
            </ol>
          )}
          <div className="flex flex-wrap items-end gap-2 border-t border-border pt-3">
            <div className="space-y-1.5">
              <label htmlFor={addId} className="block text-xs font-medium">
                New section
              </label>
              <select
                id={addId}
                value={newType}
                onChange={(event) => setNewType(event.target.value as HomepageSectionType)}
                className={cn(selectClass, "w-64")}
              >
                {HOMEPAGE_SECTION_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {SECTION_TYPE_INFO[type].label} — {SECTION_TYPE_INFO[type].hint}
                  </option>
                ))}
              </select>
            </div>
            <Button
              type="button"
              variant="outline"
              disabled={fields.length >= 30}
              onClick={() => append(newSection(newType, options))}
            >
              <Plus aria-hidden="true" data-icon="inline-start" /> Add section
            </Button>
          </div>
        </EditorSection>

        <DocumentBar
          documentKey="homepage"
          label="Homepage"
          workflow={workflow}
          published={published}
        />
      </form>
    </FormProvider>
  );
}
