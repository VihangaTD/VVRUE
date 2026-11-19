"use client";

import { ArrowDown, ArrowUp, ImagePlus, Loader2, Plus, Search, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Controller, useFormContext } from "react-hook-form";

import { Field, useFieldError } from "@/components/admin/form/fields";
import { MediaPicker } from "@/components/admin/media/media-picker";
import { MediaThumb } from "@/components/admin/media/media-tile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { searchPickerProductsAction } from "@/lib/actions/admin-discounts";
import type { MediaItem } from "@/lib/services/media";
import { cn } from "@/lib/utils";

// -----------------------------------------------------------------------------
// Date & time
// -----------------------------------------------------------------------------

/** ISO string ↔ the browser's local "YYYY-MM-DDTHH:mm" for datetime-local inputs. */
export function toLocalInput(iso: string | null | undefined) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

export function fromLocalInput(local: string) {
  return local ? new Date(local).toISOString() : "";
}

/** Date + time in the admin's local zone; stored as an ISO string ("" when empty). */
export function DateTimeField({
  name,
  label,
  hint,
  className,
}: {
  name: string;
  label: string;
  hint?: React.ReactNode;
  className?: string;
}) {
  const id = useId();
  const { control } = useFormContext();
  const error = useFieldError(name);
  return (
    <Field label={label} hint={hint} error={error} htmlFor={id} className={className}>
      <Controller
        control={control}
        name={name}
        render={({ field }) => (
          <Input
            id={id}
            type="datetime-local"
            value={toLocalInput(typeof field.value === "string" ? field.value : null)}
            onChange={(event) => field.onChange(fromLocalInput(event.target.value))}
            onBlur={field.onBlur}
            aria-invalid={error ? true : undefined}
            className="bg-card"
          />
        )}
      />
    </Field>
  );
}

// -----------------------------------------------------------------------------
// Single media file
// -----------------------------------------------------------------------------

/**
 * One file from the media library, stored as its id. `media` resolves ids to
 * thumbnails; picks are added to it through `onMedia`.
 */
export function MediaField({
  name,
  label,
  hint,
  media,
  onMedia,
  cloudinaryEnabled,
  allowVideo = false,
  folder = "content",
}: {
  name: string;
  label: string;
  hint?: React.ReactNode;
  media: Record<string, MediaItem>;
  onMedia: (item: MediaItem) => void;
  cloudinaryEnabled: boolean;
  allowVideo?: boolean;
  folder?: string;
}) {
  const id = useId();
  const { control } = useFormContext();
  const error = useFieldError(name);
  const [picker, setPicker] = useState<"IMAGE" | "VIDEO" | null>(null);
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => {
        const value = typeof field.value === "string" && field.value ? field.value : null;
        const item = value ? media[value] : undefined;
        return (
          <Field label={label} hint={hint} error={error} htmlFor={id}>
            <div className="flex flex-wrap items-center gap-3">
              <div className="size-20 shrink-0 overflow-hidden border border-border bg-muted">
                {item ? <MediaThumb item={item} size={160} /> : null}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  id={id}
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setPicker("IMAGE")}
                >
                  <ImagePlus aria-hidden="true" data-icon="inline-start" />
                  {value ? "Change image" : "Choose image"}
                </Button>
                {allowVideo ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setPicker("VIDEO")}
                  >
                    Choose video
                  </Button>
                ) : null}
                {value ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => field.onChange(null)}
                  >
                    <X aria-hidden="true" data-icon="inline-start" /> Remove
                  </Button>
                ) : null}
              </div>
              {value && !item ? (
                <p className="w-full text-xs text-muted-foreground">Selected file id {value}</p>
              ) : item?.alt ? (
                <p className="w-full truncate text-xs text-muted-foreground">Alt: {item.alt}</p>
              ) : null}
            </div>
            <MediaPicker
              open={picker !== null}
              onOpenChange={(open) => (open ? undefined : setPicker(null))}
              kind={picker ?? "IMAGE"}
              defaultFolder={folder}
              cloudinaryEnabled={cloudinaryEnabled}
              title={picker === "VIDEO" ? "Choose a video" : "Choose an image"}
              onSelect={(items) => {
                const picked = items[0];
                if (!picked) return;
                onMedia(picked);
                field.onChange(picked.id);
              }}
            />
          </Field>
        );
      }}
    />
  );
}

// -----------------------------------------------------------------------------
// Products (ordered)
// -----------------------------------------------------------------------------

export type PickerProduct = { id: string; name: string; status: string };

/** Search and pick products; the order of the list is kept. */
export function ProductPicker({
  name,
  label,
  hint,
  known,
  max = 24,
}: {
  name: string;
  label: string;
  hint?: React.ReactNode;
  /** Names for ids already in the form. */
  known: PickerProduct[];
  max?: number;
}) {
  const id = useId();
  const { control } = useFormContext();
  const error = useFieldError(name);
  const [names, setNames] = useState(() => new Map(known.map((product) => [product.id, product])));
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PickerProduct[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const request = useRef(0);

  useEffect(() => {
    const current = ++request.current;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      const result = await searchPickerProductsAction({ q: query });
      if (current !== request.current) return;
      setLoading(false);
      if (result.ok) {
        setResults(result.data);
        setSearchError(null);
      } else setSearchError(result.error);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => {
        const ids: string[] = Array.isArray(field.value) ? (field.value as string[]) : [];
        const move = (from: number, to: number) => {
          const next = [...ids];
          const [item] = next.splice(from, 1);
          if (item) next.splice(to, 0, item);
          field.onChange(next);
        };
        return (
          <Field label={label} hint={hint} error={error} htmlFor={id}>
            {ids.length > 0 ? (
              <ol className="mb-2 space-y-1" aria-label={`${label}: chosen`}>
                {ids.map((productId, index) => {
                  const product = names.get(productId);
                  return (
                    <li
                      key={productId}
                      className="flex items-center gap-2 border border-border bg-background px-2 py-1.5 text-sm"
                    >
                      <span className="w-5 font-mono text-xs text-muted-foreground">
                        {index + 1}
                      </span>
                      <span className="min-w-0 flex-1 truncate">
                        {product?.name ?? "Unknown product"}
                        {product && product.status !== "PUBLISHED" ? (
                          <span className="ml-2 text-xs text-muted-foreground">
                            ({product.status.toLowerCase()})
                          </span>
                        ) : null}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={index === 0}
                        onClick={() => move(index, index - 1)}
                        aria-label={`Move ${product?.name ?? "product"} up`}
                      >
                        <ArrowUp aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={index === ids.length - 1}
                        onClick={() => move(index, index + 1)}
                        aria-label={`Move ${product?.name ?? "product"} down`}
                      >
                        <ArrowDown aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => field.onChange(ids.filter((entry) => entry !== productId))}
                        aria-label={`Remove ${product?.name ?? "product"}`}
                      >
                        <X aria-hidden="true" />
                      </Button>
                    </li>
                  );
                })}
              </ol>
            ) : null}
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                id={id}
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search products by name or SKU"
                className="bg-card pl-9"
                aria-describedby={`${id}-results`}
              />
            </div>
            <div
              id={`${id}-results`}
              className="mt-1 max-h-48 overflow-y-auto border border-border"
            >
              {searchError ? (
                <p role="alert" className="p-2 text-xs text-destructive">
                  {searchError}
                </p>
              ) : loading && results.length === 0 ? (
                <p className="flex items-center gap-2 p-2 text-xs text-muted-foreground">
                  <Loader2 aria-hidden="true" className="size-3 animate-spin" /> Searching…
                </p>
              ) : results.length === 0 ? (
                <p className="p-2 text-xs text-muted-foreground">No matching products.</p>
              ) : (
                <ul aria-label={`${label}: search results`}>
                  {results.map((product) => {
                    const chosen = ids.includes(product.id);
                    return (
                      <li key={product.id}>
                        <button
                          type="button"
                          disabled={chosen || ids.length >= max}
                          onClick={() => {
                            setNames((map) => new Map(map).set(product.id, product));
                            field.onChange([...ids, product.id]);
                          }}
                          className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-sm hover:bg-muted disabled:opacity-50"
                        >
                          <Plus aria-hidden="true" className="size-3.5" />
                          <span className="flex-1 truncate">{product.name}</span>
                          {chosen ? (
                            <span className="text-xs text-muted-foreground">Added</span>
                          ) : product.status !== "PUBLISHED" ? (
                            <span className="text-xs text-muted-foreground">
                              {product.status.toLowerCase()}
                            </span>
                          ) : null}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </Field>
        );
      }}
    />
  );
}

// -----------------------------------------------------------------------------
// Collections (checklist)
// -----------------------------------------------------------------------------

export type PickerCollection = { id: string; name: string; isActive: boolean };

export function CollectionChecklist({
  name,
  label,
  hint,
  collections,
  ordered = false,
}: {
  name: string;
  label: string;
  hint?: React.ReactNode;
  collections: PickerCollection[];
  /** Keep the order in which they were ticked (for display order). */
  ordered?: boolean;
}) {
  const { control } = useFormContext();
  const error = useFieldError(name);
  const groupId = useId();
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => {
        const ids: string[] = Array.isArray(field.value) ? (field.value as string[]) : [];
        return (
          <fieldset
            aria-describedby={error ? `${groupId}-error` : undefined}
            className="space-y-1.5"
          >
            <legend className="mb-1 text-xs font-medium">{label}</legend>
            {collections.length === 0 ? (
              <p className="text-xs text-muted-foreground">No collections yet.</p>
            ) : (
              <div className="grid gap-1 sm:grid-cols-2">
                {collections.map((collection) => {
                  const position = ids.indexOf(collection.id);
                  return (
                    <label
                      key={collection.id}
                      className={cn(
                        "flex cursor-pointer items-center gap-2 border border-transparent px-1 py-1 text-sm",
                        position >= 0 && "border-border bg-muted/40",
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={position >= 0}
                        onChange={(event) =>
                          field.onChange(
                            event.target.checked
                              ? [...ids, collection.id]
                              : ids.filter((entry) => entry !== collection.id),
                          )
                        }
                        className="size-4 accent-[var(--foreground)]"
                      />
                      <span className="flex-1">
                        {collection.name}
                        {collection.isActive ? "" : " (hidden)"}
                      </span>
                      {ordered && position >= 0 ? (
                        <span className="font-mono text-xs text-muted-foreground">
                          {position + 1}
                        </span>
                      ) : null}
                    </label>
                  );
                })}
              </div>
            )}
            {error ? (
              <p id={`${groupId}-error`} className="text-xs text-destructive">
                {error}
              </p>
            ) : hint ? (
              <p className="text-xs text-muted-foreground">{hint}</p>
            ) : null}
          </fieldset>
        );
      }}
    />
  );
}
