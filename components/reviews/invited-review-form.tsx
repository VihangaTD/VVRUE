"use client";

import { CircleAlert, CircleCheck, ImagePlus, Loader2, Star, X } from "lucide-react";
import { useActionState, useId, useRef, useState } from "react";

import { MediaImage } from "@/components/shared/media-image";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  confirmReviewPhotoAction,
  createReviewPhotoUploadAction,
  removeReviewPhotoAction,
  submitInvitedReviewAction,
  type ReviewFormState,
} from "@/lib/actions/reviews";
import { cn } from "@/lib/utils";
import {
  FIT_OPTIONS,
  MAX_REVIEW_PHOTOS,
  REVIEW_PHOTO_MAX_BYTES,
  REVIEW_PHOTO_MIME_TYPES,
} from "@/lib/validations/reviews";

type Photo = { id: string; url: string };

/** Review form for a single-use invitation link. The core form works without JavaScript. */
export function InvitedReviewForm({
  token,
  productName,
  defaultName,
  photosEnabled,
  initialPhotos,
}: {
  token: string;
  productName: string;
  defaultName: string;
  photosEnabled: boolean;
  initialPhotos: Photo[];
}) {
  const [state, action, pending] = useActionState<ReviewFormState, FormData>(
    submitInvitedReviewAction,
    { status: "idle" },
  );
  const id = useId();
  const values = state.status === "error" ? (state.values ?? {}) : {};
  const errors = state.status === "error" ? (state.fieldErrors ?? {}) : {};
  const [rating, setRating] = useState(Number(values.rating) || 0);
  const [photos, setPhotos] = useState<Photo[]>(initialPhotos);
  const [uploading, setUploading] = useState(0);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  if (state.status === "success") {
    return (
      <p role="status" className="flex gap-3 border border-border bg-card p-5 text-sm">
        <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
        {state.message}
      </p>
    );
  }

  const error = (name: string) =>
    errors[name] ? (
      <p id={`${id}-${name}-error`} className="text-xs text-destructive">
        {errors[name]}
      </p>
    ) : null;
  const described = (name: string, hint?: string) =>
    [errors[name] ? `${id}-${name}-error` : null, hint].filter(Boolean).join(" ") || undefined;

  async function addPhotos(files: FileList | null) {
    setPhotoError(null);
    if (!files?.length) return;
    const room = MAX_REVIEW_PHOTOS - photos.length - uploading;
    const selected = Array.from(files).slice(0, Math.max(0, room));
    if (files.length > selected.length) {
      setPhotoError(`You can add up to ${MAX_REVIEW_PHOTOS} photos.`);
    }
    for (const file of selected) {
      if (!(REVIEW_PHOTO_MIME_TYPES as readonly string[]).includes(file.type)) {
        setPhotoError("Use a JPG, PNG, or WebP photo.");
        continue;
      }
      if (file.size > REVIEW_PHOTO_MAX_BYTES) {
        setPhotoError("Photos can be up to 8 MB.");
        continue;
      }
      setUploading((count) => count + 1);
      try {
        const ticket = await createReviewPhotoUploadAction({
          token,
          mimeType: file.type,
          size: file.size,
        });
        if (!ticket.ok) throw new Error(ticket.error);
        const body = new FormData();
        for (const [key, value] of Object.entries(ticket.data.fields)) body.append(key, value);
        body.append("file", file);
        const upload = await fetch(ticket.data.uploadUrl, { method: "POST", body });
        if (!upload.ok) throw new Error("The photo didn't upload. Try again.");
        const confirmed = await confirmReviewPhotoAction({ token, publicId: ticket.data.publicId });
        if (!confirmed.ok) throw new Error(confirmed.error);
        setPhotos((current) => [...current, confirmed.data]);
      } catch (caught) {
        setPhotoError(caught instanceof Error ? caught.message : "The photo didn't upload.");
      } finally {
        setUploading((count) => count - 1);
      }
    }
    if (fileInput.current) fileInput.current.value = "";
  }

  async function removePhoto(photo: Photo) {
    const result = await removeReviewPhotoAction({ token, photoId: photo.id });
    if (result.ok) setPhotos((current) => current.filter((entry) => entry.id !== photo.id));
    else setPhotoError(result.error);
  }

  return (
    <form action={action} noValidate className="space-y-6 border border-border bg-card p-5 sm:p-6">
      <input type="hidden" name="token" value={token} />
      <fieldset aria-describedby={described("rating")}>
        <legend className="text-sm font-medium">Your rating for {productName}</legend>
        <div className="mt-2 flex gap-1">
          {[1, 2, 3, 4, 5].map((value) => (
            <label
              key={value}
              className="relative grid size-11 cursor-pointer place-items-center has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring"
            >
              <input
                type="radio"
                name="rating"
                value={value}
                checked={rating === value}
                onChange={() => setRating(value)}
                className="absolute inset-0 cursor-pointer appearance-none opacity-0"
              />
              <Star
                aria-hidden="true"
                className={cn(
                  "size-7",
                  value <= rating ? "fill-foreground text-foreground" : "text-muted-foreground",
                )}
              />
              <span className="sr-only">
                {value} star{value === 1 ? "" : "s"}
              </span>
            </label>
          ))}
        </div>
        {error("rating")}
      </fieldset>

      <div className="space-y-1.5">
        <label htmlFor={`${id}-title`} className="text-sm font-medium">
          Title
        </label>
        <Input
          id={`${id}-title`}
          name="title"
          maxLength={100}
          defaultValue={values.title}
          placeholder="e.g. Heavy, soft, and the fade is perfect"
          aria-invalid={Boolean(errors.title) || undefined}
          aria-describedby={described("title")}
        />
        {error("title")}
      </div>

      <div className="space-y-1.5">
        <label htmlFor={`${id}-body`} className="text-sm font-medium">
          Your review
        </label>
        <textarea
          id={`${id}-body`}
          name="body"
          rows={6}
          maxLength={3000}
          defaultValue={values.body}
          aria-invalid={Boolean(errors.body) || undefined}
          aria-describedby={described("body", `${id}-body-hint`)}
          className="w-full border border-input bg-background px-3 py-2 text-sm"
        />
        <p id={`${id}-body-hint`} className="text-xs text-muted-foreground">
          Fit, fabric, wash, how it held up. Plain text; links and personal details may be removed.
        </p>
        {error("body")}
      </div>

      <fieldset>
        <legend className="text-sm font-medium">
          How does it fit? <span className="font-normal text-muted-foreground">(optional)</span>
        </legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {FIT_OPTIONS.map((fit) => (
            <label
              key={fit}
              className="cursor-pointer border border-input px-3 py-2 text-sm has-[:checked]:border-foreground has-[:checked]:bg-background has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring"
            >
              <input
                type="radio"
                name="fitFeedback"
                value={fit}
                defaultChecked={values.fitFeedback === fit}
                className="sr-only"
              />
              {fit}
            </label>
          ))}
        </div>
      </fieldset>

      {photosEnabled ? (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">
            Photos{" "}
            <span className="font-normal text-muted-foreground">
              (optional, up to {MAX_REVIEW_PHOTOS})
            </span>
          </legend>
          {photos.length ? (
            <ul className="flex flex-wrap gap-2" aria-label="Your photos">
              {photos.map((photo, index) => (
                <li key={photo.id} className="relative size-24 overflow-hidden bg-muted">
                  <MediaImage
                    src={photo.url}
                    alt={`Your photo ${index + 1}`}
                    fill
                    sizes="96px"
                    unoptimized
                    className="object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => void removePhoto(photo)}
                    className="absolute top-1 right-1 grid size-7 place-items-center bg-background/90"
                    aria-label={`Remove photo ${index + 1}`}
                  >
                    <X aria-hidden="true" className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {photos.length + uploading < MAX_REVIEW_PHOTOS ? (
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 border border-dashed border-input px-4 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring">
              {uploading ? (
                <Loader2
                  aria-hidden="true"
                  className="size-4 animate-spin motion-reduce:animate-none"
                />
              ) : (
                <ImagePlus aria-hidden="true" className="size-4" />
              )}
              {uploading ? "Uploading…" : "Add photos"}
              <input
                ref={fileInput}
                type="file"
                accept={REVIEW_PHOTO_MIME_TYPES.join(",")}
                multiple
                className="sr-only"
                aria-describedby={`${id}-photo-hint`}
                onChange={(event) => void addPhotos(event.target.files)}
              />
            </label>
          ) : null}
          <p id={`${id}-photo-hint`} className="text-xs text-muted-foreground">
            JPG, PNG, or WebP up to 8 MB. Photos are shown once your review is approved.
          </p>
          {photoError ? (
            <p role="alert" className="text-xs text-destructive">
              {photoError}
            </p>
          ) : null}
        </fieldset>
      ) : null}

      <div className="space-y-1.5">
        <label htmlFor={`${id}-name`} className="text-sm font-medium">
          Name shown with your review
        </label>
        <Input
          id={`${id}-name`}
          name="authorName"
          maxLength={40}
          defaultValue={values.authorName ?? defaultName}
          autoComplete="nickname"
          aria-invalid={Boolean(errors.authorName) || undefined}
          aria-describedby={described("authorName")}
        />
        {error("authorName")}
      </div>

      {state.status === "error" ? (
        <p role="alert" className="flex gap-2 text-sm text-destructive">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {state.message}
        </p>
      ) : null}
      <Button type="submit" size="lg" disabled={pending || uploading > 0}>
        {pending ? (
          <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
        ) : null}
        {pending ? "Sending…" : "Submit review"}
      </Button>
    </form>
  );
}
