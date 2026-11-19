"use client";

import { BadgeCheck, Check, EyeOff, Eye, Loader2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { MediaImage } from "@/components/shared/media-image";
import { StarRating } from "@/components/shared/star-rating";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { moderateReviewsAction, setReviewPhotoHiddenAction } from "@/lib/actions/admin-reviews";
import { formatDateTime } from "@/lib/format/date";
import { formatOrderNumber } from "@/lib/format/order-status";
import { cn } from "@/lib/utils";

type Status = "PENDING" | "APPROVED" | "REJECTED" | "HIDDEN";

export type ModerationRow = {
  id: string;
  status: Status;
  rating: number;
  title: string | null;
  body: string;
  authorName: string;
  email: string;
  fitFeedback: string | null;
  isVerifiedPurchase: boolean;
  moderationNote: string | null;
  moderatedAt: Date | null;
  createdAt: Date;
  product: { id: string; name: string; slug: string };
  order: { id: string; orderNumber: number } | null;
  moderatedBy: { name: string } | null;
  photos: Array<{ id: string; url: string | null; hidden: boolean }>;
};

const STATUS_STYLE: Record<Status, string> = {
  PENDING: "border-warning/40 text-warning",
  APPROVED: "border-success/40 text-success",
  REJECTED: "border-destructive/40 text-destructive",
  HIDDEN: "border-border text-muted-foreground",
};

type Action = "approve" | "reject" | "hide";

function useModerate() {
  const router = useRouter();
  return async (ids: string[], action: Action, note?: string) => {
    const result = await moderateReviewsAction({ ids, action, note: note || undefined });
    if (!result.ok) {
      toast.error(result.error);
      return false;
    }
    const verb = { approve: "Approved", reject: "Rejected", hide: "Hid" }[action];
    toast.success(
      `${verb} ${result.data.changed} review${result.data.changed === 1 ? "" : "s"}${
        result.data.skipped ? ` (${result.data.skipped} skipped)` : ""
      }`,
    );
    router.refresh();
    return true;
  };
}

function NoteDialog({
  trigger,
  title,
  confirmLabel,
  onConfirm,
}: {
  trigger: React.ReactNode;
  title: string;
  confirmLabel: string;
  onConfirm: (note: string) => Promise<boolean>;
}) {
  const id = useId();
  const [note, setNote] = useState("");
  return (
    <ConfirmDialog
      trigger={trigger}
      title={title}
      description={<p>The reviewer isn&apos;t notified. The review text is never changed.</p>}
      confirmLabel={confirmLabel}
      destructive
      onConfirm={async () => {
        const ok = await onConfirm(note);
        if (ok) setNote("");
        return ok ? undefined : false;
      }}
    >
      <div className="space-y-1.5">
        <label htmlFor={`${id}-note`} className="text-sm font-medium">
          Reason <span className="font-normal text-muted-foreground">(internal, optional)</span>
        </label>
        <Input
          id={`${id}-note`}
          value={note}
          maxLength={300}
          onChange={(event) => setNote(event.target.value)}
          placeholder="e.g. Personal details, spam, not about the product"
        />
      </div>
    </ConfirmDialog>
  );
}

function PhotoToggle({ photo, index }: { photo: ModerationRow["photos"][number]; index: number }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  if (!photo.url) return null;
  return (
    <li className="space-y-1">
      <a
        href={photo.url}
        target="_blank"
        rel="noopener noreferrer"
        className={cn(
          "relative block size-20 overflow-hidden bg-muted",
          photo.hidden && "opacity-40",
        )}
      >
        <MediaImage
          src={photo.url}
          alt={`Review photo ${index + 1}`}
          fill
          sizes="80px"
          className="object-cover"
        />
      </a>
      <button
        type="button"
        disabled={pending}
        className="inline-flex items-center gap-1 text-xs underline-offset-4 hover:underline"
        onClick={async () => {
          setPending(true);
          const result = await setReviewPhotoHiddenAction({
            photoId: photo.id,
            hidden: !photo.hidden,
          });
          setPending(false);
          if (!result.ok) toast.error(result.error);
          router.refresh();
        }}
      >
        {photo.hidden ? (
          <Eye aria-hidden="true" className="size-3" />
        ) : (
          <EyeOff aria-hidden="true" className="size-3" />
        )}
        {photo.hidden ? "Show" : "Hide"}
        <span className="sr-only"> photo {index + 1}</span>
      </button>
    </li>
  );
}

export function ReviewModerationList({
  rows,
  filtered,
}: {
  rows: ModerationRow[];
  filtered: boolean;
}) {
  const moderate = useModerate();
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkPending, setBulkPending] = useState(false);
  const selectable = rows.filter((row) => row.status === "PENDING").map((row) => row.id);
  const allSelected =
    selectable.length > 0 && selectable.every((rowId) => selected.includes(rowId));

  if (rows.length === 0) {
    return (
      <EmptyState
        title={filtered ? "No matching reviews" : "No reviews yet"}
        description={
          filtered
            ? "Try another filter."
            : "Reviews arrive from buyers' invitation links after delivery."
        }
        className="py-10"
      />
    );
  }

  const bulk = async (action: "approve" | "reject") => {
    setBulkPending(true);
    const ok = await moderate(selected, action);
    setBulkPending(false);
    if (ok) setSelected([]);
  };

  return (
    <div className="space-y-3">
      {selectable.length ? (
        <div className="flex flex-wrap items-center gap-3 border border-border bg-card p-3 text-sm">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={(event) => setSelected(event.target.checked ? selectable : [])}
              className="size-4 accent-[var(--foreground)]"
            />
            Select all pending on this page
          </label>
          <span className="text-muted-foreground">{selected.length} selected</span>
          <Button
            type="button"
            size="sm"
            disabled={!selected.length || bulkPending}
            onClick={() => void bulk("approve")}
          >
            {bulkPending ? (
              <Loader2 aria-hidden="true" className="animate-spin" />
            ) : (
              <Check aria-hidden="true" data-icon="inline-start" />
            )}
            Approve selected
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!selected.length || bulkPending}
            onClick={() => void bulk("reject")}
          >
            <X aria-hidden="true" data-icon="inline-start" /> Reject selected
          </Button>
        </div>
      ) : null}
      <ul className="space-y-3">
        {rows.map((row) => (
          <li
            key={row.id}
            data-review-status={row.status}
            className="space-y-3 border border-border bg-card p-4"
            aria-label={`Review of ${row.product.name} by ${row.authorName}`}
          >
            <div className="flex flex-wrap items-start gap-3">
              {row.status === "PENDING" ? (
                <input
                  type="checkbox"
                  aria-label={`Select review by ${row.authorName}`}
                  checked={selected.includes(row.id)}
                  onChange={(event) =>
                    setSelected((current) =>
                      event.target.checked
                        ? [...current, row.id]
                        : current.filter((value) => value !== row.id),
                    )
                  }
                  className="mt-1 size-4 accent-[var(--foreground)]"
                />
              ) : null}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <StarRating rating={row.rating} className="text-highlight" />
                  <span className={cn("eyebrow border px-1.5 py-0.5", STATUS_STYLE[row.status])}>
                    {row.status.toLowerCase()}
                  </span>
                  {row.isVerifiedPurchase ? (
                    <span className="eyebrow inline-flex items-center gap-1 text-success">
                      <BadgeCheck aria-hidden="true" className="size-3.5" /> Verified purchase
                    </span>
                  ) : (
                    <span className="eyebrow text-warning">Not verified</span>
                  )}
                </div>
                <p className="text-sm">
                  <Link
                    href={`/products/${row.product.slug}`}
                    target="_blank"
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {row.product.name}
                  </Link>
                  <span className="text-muted-foreground">
                    {" "}
                    · {row.authorName} ({row.email}) · {formatDateTime(row.createdAt)}
                    {row.order ? (
                      <>
                        {" · "}
                        <Link
                          href={`/admin/orders/${row.order.id}`}
                          className="font-mono text-xs underline-offset-4 hover:underline"
                        >
                          {formatOrderNumber(row.order.orderNumber)}
                        </Link>
                      </>
                    ) : null}
                  </span>
                </p>
              </div>
            </div>
            {row.title ? <p className="font-semibold">{row.title}</p> : null}
            <p className="text-sm break-words whitespace-pre-line">{row.body}</p>
            {row.fitFeedback ? (
              <p className="text-xs text-muted-foreground">Fit: {row.fitFeedback}</p>
            ) : null}
            {row.photos.length ? (
              <ul className="flex flex-wrap gap-3" aria-label="Photos">
                {row.photos.map((photo, index) => (
                  <PhotoToggle key={photo.id} photo={photo} index={index} />
                ))}
              </ul>
            ) : null}
            {row.moderationNote || row.moderatedBy ? (
              <p className="text-xs text-muted-foreground">
                {row.moderatedBy ? `Moderated by ${row.moderatedBy.name}` : "Moderated"}
                {row.moderatedAt ? ` · ${formatDateTime(row.moderatedAt)}` : ""}
                {row.moderationNote ? ` · ${row.moderationNote}` : ""}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {row.status !== "APPROVED" ? (
                <Button type="button" size="sm" onClick={() => void moderate([row.id], "approve")}>
                  <Check aria-hidden="true" data-icon="inline-start" />
                  {row.status === "PENDING" ? "Approve" : "Restore"}
                </Button>
              ) : null}
              {row.status === "PENDING" ? (
                <NoteDialog
                  trigger={
                    <Button type="button" size="sm" variant="outline">
                      <X aria-hidden="true" data-icon="inline-start" /> Reject
                    </Button>
                  }
                  title="Reject this review?"
                  confirmLabel="Reject"
                  onConfirm={(note) => moderate([row.id], "reject", note)}
                />
              ) : null}
              {row.status === "APPROVED" ? (
                <NoteDialog
                  trigger={
                    <Button type="button" size="sm" variant="outline">
                      <EyeOff aria-hidden="true" data-icon="inline-start" /> Hide
                    </Button>
                  }
                  title="Hide this review from the store?"
                  confirmLabel="Hide"
                  onConfirm={(note) => moderate([row.id], "hide", note)}
                />
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
