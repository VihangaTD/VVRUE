"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowDown, ArrowUp, ImagePlus, Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";

import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { MediaPicker } from "@/components/admin/media/media-picker";
import { MediaThumb } from "@/components/admin/media/media-tile";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  deleteCollectionAction,
  moveCollectionAction,
  saveCollectionAction,
} from "@/lib/actions/admin-collections";
import { slugifyValue } from "@/lib/catalog/query";
import type { AdminCollection } from "@/lib/services/admin-collections";
import type { MediaItem } from "@/lib/services/media";
import { collectionInputSchema, type CollectionInput } from "@/lib/validations/product";

type Output = z.output<typeof collectionInputSchema>;

function CollectionForm({
  collection,
  cloudinaryEnabled,
  onDone,
}: {
  collection: AdminCollection | null;
  cloudinaryEnabled: boolean;
  onDone: () => void;
}) {
  const router = useRouter();
  const [hero, setHero] = useState<MediaItem | null>(collection?.heroImage ?? null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [slugTouched, setSlugTouched] = useState(Boolean(collection));
  const form = useForm<CollectionInput, unknown, Output>({
    resolver: zodResolver(collectionInputSchema),
    defaultValues: {
      name: collection?.name ?? "",
      slug: collection?.slug ?? "",
      description: collection?.description ?? "",
      heroImageId: collection?.heroImage?.id ?? null,
      isActive: collection?.isActive ?? true,
      isFeatured: collection?.isFeatured ?? false,
      seoTitle: collection?.seoTitle ?? "",
      seoDescription: collection?.seoDescription ?? "",
    },
  });
  const { register, handleSubmit, setValue, setError, formState, control } = form;
  const slug = useWatch({ control, name: "slug" });
  const errors = formState.errors;

  const submit = async (_data: Output) => {
    const result = await saveCollectionAction({
      id: collection?.id ?? null,
      data: form.getValues(),
    });
    if (!result.ok) {
      for (const [path, message] of Object.entries(result.fieldErrors ?? {})) {
        setError(path.replace(/^data\./, "") as keyof CollectionInput, { message });
      }
      toast.error(result.error);
      return;
    }
    toast.success(collection ? "Collection saved" : "Collection created");
    onDone();
    router.refresh();
  };

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(submit)(event)} className="space-y-3">
      <div className="space-y-1">
        <label htmlFor="collection-name" className="block text-xs font-medium">
          Name
        </label>
        <Input
          id="collection-name"
          {...register("name", {
            onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
              if (!slugTouched) setValue("slug", slugifyValue(event.target.value));
            },
          })}
          aria-invalid={errors.name ? true : undefined}
        />
        {errors.name ? <p className="text-xs text-destructive">{errors.name.message}</p> : null}
      </div>
      <div className="space-y-1">
        <label htmlFor="collection-slug" className="block text-xs font-medium">
          URL slug
        </label>
        <Input
          id="collection-slug"
          {...register("slug")}
          onKeyDown={() => setSlugTouched(true)}
          aria-invalid={errors.slug ? true : undefined}
        />
        <p className="text-xs text-muted-foreground">/collections/{slug || "…"}</p>
        {errors.slug ? <p className="text-xs text-destructive">{errors.slug.message}</p> : null}
      </div>
      <div className="space-y-1">
        <label htmlFor="collection-description" className="block text-xs font-medium">
          Description
        </label>
        <Textarea id="collection-description" rows={3} {...register("description")} />
      </div>
      <div className="space-y-1">
        <p className="text-xs font-medium">Hero image</p>
        <div className="flex items-center gap-3">
          <div className="size-16 shrink-0 overflow-hidden bg-muted">
            {hero ? <MediaThumb item={hero} size={128} /> : null}
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => setPickerOpen(true)}>
            <ImagePlus aria-hidden="true" data-icon="inline-start" /> {hero ? "Change" : "Choose"}
          </Button>
          {hero ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setHero(null);
                setValue("heroImageId", null, { shouldDirty: true });
              }}
            >
              <X aria-hidden="true" data-icon="inline-start" /> Remove
            </Button>
          ) : null}
        </div>
      </div>
      <div className="flex flex-wrap gap-4">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            {...register("isActive")}
            className="size-4 accent-[var(--foreground)]"
          />{" "}
          Visible in the store
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            {...register("isFeatured")}
            className="size-4 accent-[var(--foreground)]"
          />{" "}
          Featured
        </label>
      </div>
      <details className="border border-border p-2">
        <summary className="cursor-pointer text-xs font-medium">Search engine listing</summary>
        <div className="mt-2 space-y-2">
          <Input
            {...register("seoTitle")}
            placeholder="SEO title (70 characters)"
            maxLength={70}
            aria-label="SEO title"
          />
          <Textarea
            {...register("seoDescription")}
            rows={2}
            placeholder="Meta description (170 characters)"
            maxLength={170}
            aria-label="Meta description"
          />
        </div>
      </details>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone} disabled={formState.isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" disabled={formState.isSubmitting}>
          {formState.isSubmitting ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          {collection ? "Save collection" : "Create collection"}
        </Button>
      </DialogFooter>
      <MediaPicker
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        kind="IMAGE"
        defaultFolder="collections"
        cloudinaryEnabled={cloudinaryEnabled}
        title="Choose a hero image"
        onSelect={(items) => {
          const item = items[0];
          if (!item) return;
          setHero(item);
          setValue("heroImageId", item.id, { shouldDirty: true });
        }}
      />
    </form>
  );
}

/** Collections list: create, edit, reorder, delete. Product membership is set in the product editor. */
export function CollectionManager({
  collections,
  cloudinaryEnabled,
}: {
  collections: AdminCollection[];
  cloudinaryEnabled: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<AdminCollection | "new" | null>(null);

  const move = async (id: string, direction: "up" | "down") => {
    const result = await moveCollectionAction({ id, direction });
    if (!result.ok) return void toast.error(result.error);
    router.refresh();
  };

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button onClick={() => setEditing("new")}>
          <Plus aria-hidden="true" data-icon="inline-start" /> New collection
        </Button>
      </div>
      {collections.length === 0 ? (
        <EmptyState
          title="No collections yet"
          description="Group products into curated drops, like a seasonal series."
        />
      ) : (
        <ol className="space-y-2" aria-label="Collections in store order">
          {collections.map((collection, index) => (
            <li
              key={collection.id}
              className="flex flex-wrap items-center gap-3 border border-border bg-card p-3 sm:flex-nowrap"
            >
              <div className="size-14 shrink-0 overflow-hidden bg-muted">
                {collection.heroImage ? (
                  <MediaThumb item={collection.heroImage} size={112} />
                ) : null}
              </div>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {collection.name}
                  {!collection.isActive ? (
                    <span className="border border-border px-1 text-[0.75rem] text-muted-foreground">
                      Hidden
                    </span>
                  ) : null}
                  {collection.isFeatured ? (
                    <span className="border border-border px-1 text-[0.75rem]">Featured</span>
                  ) : null}
                </p>
                <p className="text-xs text-muted-foreground">
                  /collections/{collection.slug} · {collection.liveProductCount} live of{" "}
                  {collection.productCount} product
                  {collection.productCount === 1 ? "" : "s"}
                  {collection.homepageSections > 0 ? ` · on the homepage` : ""}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => move(collection.id, "up")}
                  disabled={index === 0}
                  aria-label={`Move ${collection.name} up`}
                >
                  <ArrowUp aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => move(collection.id, "down")}
                  disabled={index === collections.length - 1}
                  aria-label={`Move ${collection.name} down`}
                >
                  <ArrowDown aria-hidden="true" />
                </Button>
                <Button asChild variant="ghost" size="sm">
                  <Link href={`/admin/products?collection=${collection.id}`}>Products</Link>
                </Button>
                <Button variant="outline" size="sm" onClick={() => setEditing(collection)}>
                  <Pencil aria-hidden="true" data-icon="inline-start" /> Edit
                </Button>
                <ConfirmDialog
                  trigger={
                    <Button variant="ghost" size="icon-sm" aria-label={`Delete ${collection.name}`}>
                      <Trash2 aria-hidden="true" />
                    </Button>
                  }
                  title={`Delete ${collection.name}?`}
                  description={
                    collection.homepageSections > 0
                      ? "It's used on the homepage, so it can't be deleted. Hide it instead, or change the homepage first."
                      : "Products stay as they are; they're just no longer grouped here. This can't be undone."
                  }
                  confirmLabel="Delete"
                  destructive
                  onConfirm={async () => {
                    const result = await deleteCollectionAction({ id: collection.id });
                    if (!result.ok) {
                      toast.error(result.error);
                      return false;
                    }
                    toast.success("Collection deleted");
                    router.refresh();
                  }}
                />
              </div>
            </li>
          ))}
        </ol>
      )}
      <Dialog
        open={editing !== null}
        onOpenChange={(open) => (open ? undefined : setEditing(null))}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing === "new" ? "New collection" : "Edit collection"}</DialogTitle>
            <DialogDescription>
              Add products to collections from each product&apos;s editor.
            </DialogDescription>
          </DialogHeader>
          {editing !== null ? (
            <CollectionForm
              key={editing === "new" ? "new" : editing.id}
              collection={editing === "new" ? null : editing}
              cloudinaryEnabled={cloudinaryEnabled}
              onDone={() => setEditing(null)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
