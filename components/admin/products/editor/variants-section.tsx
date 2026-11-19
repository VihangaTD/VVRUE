"use client";

import { Plus, Trash2, Wand2 } from "lucide-react";
import { useId, useState } from "react";
import { useFieldArray, useFormContext, useWatch } from "react-hook-form";

import { EditorSection, useFieldError } from "@/components/admin/products/editor/fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { buildSku, skuPrefixFromName, STANDARD_SIZES } from "@/lib/catalog/sku";
import type { ProductInput, VariantInput } from "@/lib/validations/product";
import { cn } from "@/lib/utils";

/** Swatch suggestions for the brand palette and common garment colours. */
const KNOWN_SWATCHES: Record<string, string> = {
  black: "#181817",
  "washed black": "#2b2a28",
  cream: "#ede5d6",
  "vintage cream": "#ede5d6",
  bone: "#e6dcc8",
  olive: "#777b63",
  "faded olive": "#777b63",
  rust: "#a44c32",
  "burnt rust": "#a44c32",
  taupe: "#b6aa98",
  "dusty taupe": "#b6aa98",
  white: "#f4f1ea",
  grey: "#8f8c85",
  "ash grey": "#8f8c85",
  navy: "#3e4757",
  "faded navy": "#3e4757",
  sand: "#c8b694",
};

export function suggestSwatch(color: string) {
  return KNOWN_SWATCHES[color.trim().toLowerCase()] ?? "#777777";
}

type Stock = Record<string, { reserved: number; stock: number }>;

function VariantCell({
  name,
  label,
  row,
  className,
  ...props
}: {
  name: string;
  label: string;
  row: number;
  className?: string;
} & React.ComponentProps<"input">) {
  const id = useId();
  const { register } = useFormContext<ProductInput>();
  const error = useFieldError(name);
  return (
    <div className={cn("min-w-0 space-y-1", className)}>
      <label
        htmlFor={id}
        className="block text-[0.8125rem] font-medium text-muted-foreground @4xl:sr-only"
      >
        {label}
      </label>
      <Input
        id={id}
        {...register(name as never, props.type === "number" ? { valueAsNumber: true } : undefined)}
        {...props}
        aria-label={`${label}, variant ${row + 1}`}
        aria-invalid={error ? true : undefined}
        title={error}
        className={cn("h-9 bg-background px-2 text-sm", error && "border-destructive")}
      />
      {error ? <p className="text-[0.8125rem] text-destructive">{error}</p> : null}
    </div>
  );
}

/**
 * Size × colour variants: each with its own SKU, stock, optional price, and
 * low-stock threshold. Stock edits are written to the inventory ledger.
 */
export function VariantsSection({
  stock,
  currency,
  defaultThreshold,
}: {
  stock: Stock;
  currency: string;
  defaultThreshold: number;
}) {
  const { control, getValues, register } = useFormContext<ProductInput>();
  const { fields, append, remove } = useFieldArray({ control, name: "variants", keyName: "key" });
  const name = useWatch({ control, name: "name" });
  const arrayError = useFieldError("variants");
  const [colors, setColors] = useState<Array<{ name: string; hex: string }>>([
    { name: "", hex: "#181817" },
  ]);
  const [sizes, setSizes] = useState<string[]>(["S", "M", "L", "XL"]);
  const [prefix, setPrefix] = useState("");
  const generatorId = useId();
  const effectivePrefix = prefix || skuPrefixFromName(name || "item");
  const combinations = colors.filter((entry) => entry.name.trim()).length * sizes.length;

  const generate = () => {
    const existing = new Set(
      getValues("variants").map(
        (variant) => `${variant.color.toLowerCase()}|${variant.size.toUpperCase()}`,
      ),
    );
    const rows: VariantInput[] = [];
    for (const color of colors.filter((entry) => entry.name.trim())) {
      for (const size of sizes) {
        const key = `${color.name.trim().toLowerCase()}|${size}`;
        if (existing.has(key)) continue;
        rows.push({
          color: color.name.trim(),
          colorHex: color.hex,
          size,
          sku: buildSku(effectivePrefix, color.name, size),
          price: "",
          compareAtPrice: "",
          stock: 0,
          lowStockThreshold: defaultThreshold,
          isActive: true,
        });
      }
    }
    if (rows.length) append(rows);
  };

  return (
    <EditorSection
      id="variants"
      title={`Variants (${fields.length})`}
      description="One row per colour and size. Stock changes here are recorded in the inventory history."
    >
      <details
        className="border border-dashed border-border bg-background p-3"
        open={fields.length === 0}
      >
        <summary className="flex cursor-pointer items-center gap-2 text-sm font-medium">
          <Wand2 aria-hidden="true" className="size-4" /> Generate variants
        </summary>
        <div className="mt-3 space-y-3">
          <fieldset className="space-y-2">
            <legend className="text-xs font-medium">Colours</legend>
            {colors.map((color, index) => (
              <div key={index} className="flex items-center gap-2">
                <input
                  type="color"
                  value={color.hex}
                  onChange={(event) =>
                    setColors((list) =>
                      list.map((entry, i) =>
                        i === index ? { ...entry, hex: event.target.value } : entry,
                      ),
                    )
                  }
                  className="size-9 shrink-0 cursor-pointer border border-input bg-transparent p-0.5"
                  aria-label={`Swatch for colour ${index + 1}`}
                />
                <Input
                  value={color.name}
                  onChange={(event) =>
                    setColors((list) =>
                      list.map((entry, i) =>
                        i === index
                          ? {
                              name: event.target.value,
                              hex:
                                entry.hex === suggestSwatch(entry.name) || entry.hex === "#181817"
                                  ? suggestSwatch(event.target.value)
                                  : entry.hex,
                            }
                          : entry,
                      ),
                    )
                  }
                  placeholder="e.g. Black"
                  aria-label={`Colour ${index + 1} name`}
                  className="h-9 bg-card"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => setColors((list) => list.filter((_, i) => i !== index))}
                  disabled={colors.length === 1}
                  aria-label={`Remove colour ${index + 1}`}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setColors((list) => [...list, { name: "", hex: "#777777" }])}
            >
              <Plus aria-hidden="true" data-icon="inline-start" /> Add colour
            </Button>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-xs font-medium">Sizes</legend>
            <div className="flex flex-wrap gap-1.5">
              {STANDARD_SIZES.map((size) => (
                <label key={size} className="cursor-pointer">
                  <input
                    type="checkbox"
                    className="peer sr-only"
                    checked={sizes.includes(size)}
                    onChange={(event) =>
                      setSizes((list) =>
                        event.target.checked
                          ? STANDARD_SIZES.filter((entry) => list.includes(entry) || entry === size)
                          : list.filter((entry) => entry !== size),
                      )
                    }
                  />
                  <span className="inline-grid h-9 min-w-11 place-items-center border border-input px-2 font-mono text-xs peer-checked:border-foreground peer-checked:bg-foreground peer-checked:text-background peer-focus-visible:ring-2 peer-focus-visible:ring-ring">
                    {size}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <label htmlFor={generatorId} className="block text-xs font-medium">
                SKU prefix
              </label>
              <Input
                id={generatorId}
                value={prefix}
                onChange={(event) => setPrefix(event.target.value.toUpperCase())}
                placeholder={skuPrefixFromName(name || "item")}
                className="h-9 w-40 bg-card font-mono"
              />
            </div>
            <Button
              type="button"
              onClick={generate}
              disabled={!colors.some((entry) => entry.name.trim()) || sizes.length === 0}
            >
              {combinations > 0
                ? `Add ${combinations} combination${combinations === 1 ? "" : "s"}`
                : "Add combinations"}
            </Button>
            <p className="text-xs text-muted-foreground">
              e.g. {buildSku(effectivePrefix, colors[0]?.name || "Black", sizes[0] ?? "M")}.
              Existing combinations are skipped.
            </p>
          </div>
        </div>
      </details>

      {arrayError ? <p className="text-sm text-destructive">{arrayError}</p> : null}

      {fields.length > 0 ? (
        // Rows switch to a table layout when the section (not the viewport) is wide enough.
        <div className="@container space-y-2">
          <div className="hidden grid-cols-[2.25rem_minmax(6rem,1fr)_4.5rem_minmax(9rem,1.3fr)_6rem_6rem_5.5rem_4.5rem_3.5rem_2.25rem] gap-2 px-2 text-[0.8125rem] font-medium text-muted-foreground @4xl:grid">
            <span />
            <span>Colour</span>
            <span>Size</span>
            <span>SKU</span>
            <span>Price ({currency})</span>
            <span>Compare-at</span>
            <span>Stock</span>
            <span>Low at</span>
            <span>Active</span>
            <span />
          </div>
          <ul className="space-y-2" aria-label="Variants">
            {fields.map((field, index) => {
              const id = getValues(`variants.${index}.id`);
              const held = id ? (stock[id]?.reserved ?? 0) : 0;
              return (
                <li
                  key={field.key}
                  className="grid grid-cols-2 gap-2 border border-border bg-background p-2 @4xl:grid-cols-[2.25rem_minmax(6rem,1fr)_4.5rem_minmax(9rem,1.3fr)_6rem_6rem_5.5rem_4.5rem_3.5rem_2.25rem] @4xl:items-start"
                >
                  <div className="col-span-2 flex items-center gap-2 @4xl:col-span-1">
                    <SwatchInput index={index} />
                    <span className="text-xs text-muted-foreground @4xl:hidden">
                      Variant {index + 1}
                    </span>
                  </div>
                  <VariantCell row={index} name={`variants.${index}.color`} label="Colour" />
                  <VariantCell
                    row={index}
                    name={`variants.${index}.size`}
                    label="Size"
                    className="uppercase"
                  />
                  <VariantCell
                    row={index}
                    name={`variants.${index}.sku`}
                    label="SKU"
                    className="col-span-2 @4xl:col-span-1 [&_input]:font-mono [&_input]:uppercase"
                  />
                  <VariantCell
                    row={index}
                    name={`variants.${index}.price`}
                    label="Price override"
                    inputMode="decimal"
                    placeholder="Base"
                  />
                  <VariantCell
                    row={index}
                    name={`variants.${index}.compareAtPrice`}
                    label="Compare-at"
                    inputMode="decimal"
                    placeholder="—"
                  />
                  <div>
                    <VariantCell
                      row={index}
                      name={`variants.${index}.stock`}
                      label="Stock on hand"
                      type="number"
                      min={held}
                      step={1}
                    />
                    {held > 0 ? (
                      <p className="text-[0.8125rem] text-muted-foreground">{held} held</p>
                    ) : null}
                  </div>
                  <VariantCell
                    row={index}
                    name={`variants.${index}.lowStockThreshold`}
                    label="Low-stock threshold"
                    type="number"
                    min={0}
                    step={1}
                  />
                  <label className="flex h-9 items-center gap-2 text-xs @4xl:justify-center">
                    <input
                      type="checkbox"
                      {...register(`variants.${index}.isActive`)}
                      className="size-4 accent-[var(--foreground)]"
                    />
                    <span className="@4xl:sr-only">Active</span>
                  </label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="justify-self-end"
                    onClick={() => remove(index)}
                    aria-label={`Remove variant ${index + 1}`}
                    title={id ? "Removing a variant with history deactivates it instead" : "Remove"}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </li>
              );
            })}
          </ul>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              append({
                color: "",
                colorHex: "#777777",
                size: "",
                sku: "",
                price: "",
                compareAtPrice: "",
                stock: 0,
                lowStockThreshold: defaultThreshold,
                isActive: true,
              })
            }
          >
            <Plus aria-hidden="true" data-icon="inline-start" /> Add one variant
          </Button>
          <p className="text-xs text-muted-foreground">
            Removing a variant that has sold or has stock history deactivates it instead of deleting
            it, so past orders keep their details.
          </p>
        </div>
      ) : null}
    </EditorSection>
  );
}

function SwatchInput({ index }: { index: number }) {
  const { control, setValue } = useFormContext<ProductInput>();
  const hex = useWatch({ control, name: `variants.${index}.colorHex` });
  return (
    <input
      type="color"
      value={hex ?? "#777777"}
      onChange={(event) =>
        setValue(`variants.${index}.colorHex`, event.target.value, { shouldDirty: true })
      }
      className="size-9 cursor-pointer border border-input bg-transparent p-0.5"
      aria-label={`Swatch for variant ${index + 1}`}
    />
  );
}
