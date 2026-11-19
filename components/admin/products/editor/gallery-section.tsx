"use client";

import { ArrowDown, ArrowUp, GripVertical, ImagePlus, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import { useFieldArray, useFormContext, useWatch } from "react-hook-form";

import { MediaPicker } from "@/components/admin/media/media-picker";
import { MediaThumb } from "@/components/admin/media/media-tile";
import { EditorSection, useFieldError } from "@/components/admin/products/editor/fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { MediaItem } from "@/lib/services/media";
import type { ProductInput } from "@/lib/validations/product";
import { cn } from "@/lib/utils";

const SHOTS = [
  { value: "FRONT", label: "Front" },
  { value: "BACK", label: "Back" },
  { value: "DETAIL", label: "Detail" },
  { value: "LIFESTYLE", label: "Lifestyle" },
] as const;

function AltInput({ index }: { index: number }) {
  const id = useId();
  const { register } = useFormContext<ProductInput>();
  const error = useFieldError(`images.${index}.alt`);
  return (
    <div className="space-y-1 sm:col-span-2">
      <label htmlFor={id} className="block text-[0.8125rem] font-medium text-muted-foreground">
        Alt text
      </label>
      <Input
        id={id}
        {...register(`images.${index}.alt`)}
        maxLength={250}
        placeholder="e.g. Front of the black oversized tee"
        aria-invalid={error ? true : undefined}
        className="h-9 bg-background"
      />
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

/**
 * Front/back/detail/lifestyle images in display order. The first image is
 * the product's main image; colour-tagged shots show for that colourway.
 */
export function GallerySection({
  initialMedia,
  cloudinaryEnabled,
}: {
  initialMedia: Record<string, MediaItem>;
  cloudinaryEnabled: boolean;
}) {
  const { control, register } = useFormContext<ProductInput>();
  const { fields, append, remove, move } = useFieldArray({
    control,
    name: "images",
    keyName: "key",
  });
  const variants = useWatch({ control, name: "variants" });
  const colors = [
    ...new Set((variants ?? []).map((variant) => variant.color.trim()).filter(Boolean)),
  ];
  const [media, setMedia] = useState(initialMedia);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  return (
    <EditorSection
      id="images"
      title={`Images (${fields.length})`}
      description="Drag or use the arrows to order. The first image is the main image on cards and the product page."
      actions={
        <Button type="button" variant="outline" size="sm" onClick={() => setPickerOpen(true)}>
          <ImagePlus aria-hidden="true" data-icon="inline-start" /> Add images
        </Button>
      }
    >
      {fields.length === 0 ? (
        <p className="border border-dashed border-border bg-background p-6 text-center text-sm text-muted-foreground">
          No images yet. Add front, back, detail, and lifestyle shots from the media library.
        </p>
      ) : (
        <ol className="space-y-2" aria-label="Image order">
          {fields.map((field, index) => {
            const item = media[field.mediaAssetId];
            return (
              <li
                key={field.key}
                draggable
                onDragStart={(event) => {
                  setDragIndex(index);
                  event.dataTransfer.effectAllowed = "move";
                }}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  if (dragIndex !== null && dragIndex !== index) move(dragIndex, index);
                  setDragIndex(null);
                }}
                onDragEnd={() => setDragIndex(null)}
                className={cn(
                  "grid grid-cols-[auto_4rem_1fr_auto] gap-3 border border-border bg-background p-2",
                  dragIndex === index && "opacity-50",
                )}
              >
                <div className="flex flex-col items-center gap-1 pt-1">
                  <GripVertical
                    aria-hidden="true"
                    className="hidden size-4 cursor-grab text-muted-foreground sm:block"
                  />
                  <span className="font-mono text-xs text-muted-foreground">{index + 1}</span>
                </div>
                <div className="relative aspect-[4/5] overflow-hidden bg-muted">
                  {item ? <MediaThumb item={item} size={160} /> : null}
                  {index === 0 ? (
                    <span className="absolute bottom-0 left-0 bg-foreground px-1 text-[0.6875rem] font-medium text-background">
                      MAIN
                    </span>
                  ) : null}
                </div>
                <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label
                      htmlFor={`${field.key}-shot`}
                      className="block text-[0.8125rem] font-medium text-muted-foreground"
                    >
                      Shot
                    </label>
                    <select
                      id={`${field.key}-shot`}
                      {...register(`images.${index}.type`)}
                      className="h-9 w-full border border-input bg-background px-2 text-sm"
                    >
                      {SHOTS.map((shot) => (
                        <option key={shot.value} value={shot.value}>
                          {shot.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor={`${field.key}-color`}
                      className="block text-[0.8125rem] font-medium text-muted-foreground"
                    >
                      Colourway
                    </label>
                    <select
                      id={`${field.key}-color`}
                      {...register(`images.${index}.color`, {
                        setValueAs: (value: string) => value || null,
                      })}
                      className="h-9 w-full border border-input bg-background px-2 text-sm"
                    >
                      <option value="">All colours</option>
                      {colors.map((color) => (
                        <option key={color} value={color}>
                          {color}
                        </option>
                      ))}
                    </select>
                  </div>
                  <AltInput index={index} />
                </div>
                <div className="flex flex-col gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => move(index, index - 1)}
                    disabled={index === 0}
                    aria-label={`Move image ${index + 1} up`}
                  >
                    <ArrowUp aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => move(index, index + 1)}
                    disabled={index === fields.length - 1}
                    aria-label={`Move image ${index + 1} down`}
                  >
                    <ArrowDown aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => remove(index)}
                    aria-label={`Remove image ${index + 1}`}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <MediaPicker
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        kind="IMAGE"
        excludeIds={fields.map((field) => field.mediaAssetId)}
        cloudinaryEnabled={cloudinaryEnabled}
        onSelect={(items) => {
          setMedia((map) => ({
            ...map,
            ...Object.fromEntries(items.map((item) => [item.id, item])),
          }));
          append(
            items.map((item, offset) => ({
              mediaAssetId: item.id,
              type: fields.length + offset === 0 ? ("FRONT" as const) : ("DETAIL" as const),
              color: null,
              alt: item.alt ?? "",
            })),
          );
        }}
      />
    </EditorSection>
  );
}
