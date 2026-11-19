"use client";

import {
  Archive,
  ArchiveRestore,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  MoreHorizontal,
  Pencil,
  Send,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  deleteProductAction,
  duplicateProductAction,
  setProductStatusAction,
} from "@/lib/actions/admin-products";

export type ProductActionTarget = {
  id: string;
  name: string;
  slug: string;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  hasOrders: boolean;
};

type Pending = { kind: "archive" | "delete" } | null;

/** Row / header menu: edit, preview, duplicate, publish, archive, restore, delete. */
export function ProductActions({
  product,
  showEdit = true,
  align = "end",
}: {
  product: ProductActionTarget;
  showEdit?: boolean;
  align?: "start" | "end";
}) {
  const router = useRouter();
  const [confirm, setConfirm] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);

  const setStatus = async (status: ProductActionTarget["status"], message: string) => {
    setBusy(true);
    const result = await setProductStatusAction({ ids: [product.id], status });
    setBusy(false);
    if (!result.ok) return void toast.error(result.error);
    if (result.data.skipped.length)
      return void toast.error(`Not changed: ${result.data.skipped[0]?.reason}.`);
    toast.success(message);
    router.refresh();
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Actions for ${product.name}`}
            disabled={busy}
          >
            <MoreHorizontal aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align={align} className="w-52">
          {showEdit ? (
            <DropdownMenuItem asChild>
              <Link href={`/admin/products/${product.id}/edit`}>
                <Pencil aria-hidden="true" /> Edit
              </Link>
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem asChild>
            <Link href={`/admin/products/${product.id}/preview`}>
              <Eye aria-hidden="true" /> Preview
            </Link>
          </DropdownMenuItem>
          {product.status === "PUBLISHED" ? (
            <DropdownMenuItem asChild>
              <Link href={`/products/${product.slug}`} target="_blank" rel="noopener">
                <ExternalLink aria-hidden="true" /> View on store
              </Link>
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem
            onSelect={async () => {
              const result = await duplicateProductAction({ id: product.id });
              if (!result.ok) return void toast.error(result.error);
              toast.success("Duplicated as a draft");
              router.push(`/admin/products/${result.data.id}/edit`);
            }}
          >
            <Copy aria-hidden="true" /> Duplicate
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {product.status === "DRAFT" ? (
            <DropdownMenuItem onSelect={() => setStatus("PUBLISHED", "Published")}>
              <Send aria-hidden="true" /> Publish
            </DropdownMenuItem>
          ) : null}
          {product.status === "PUBLISHED" ? (
            <DropdownMenuItem onSelect={() => setStatus("DRAFT", "Unpublished (now a draft)")}>
              <EyeOff aria-hidden="true" /> Unpublish
            </DropdownMenuItem>
          ) : null}
          {product.status === "ARCHIVED" ? (
            <DropdownMenuItem onSelect={() => setStatus("DRAFT", "Restored as a draft")}>
              <ArchiveRestore aria-hidden="true" /> Restore
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => setConfirm({ kind: "archive" })}>
              <Archive aria-hidden="true" /> Archive
            </DropdownMenuItem>
          )}
          {product.status !== "PUBLISHED" && !product.hasOrders ? (
            <DropdownMenuItem variant="destructive" onSelect={() => setConfirm({ kind: "delete" })}>
              <Trash2 aria-hidden="true" /> Delete permanently
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>

      <AlertDialog
        open={confirm !== null}
        onOpenChange={(open) => (open ? undefined : setConfirm(null))}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm?.kind === "delete" ? `Delete ${product.name}?` : `Archive ${product.name}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.kind === "delete"
                ? "This product has never sold. It and its variants, images links, and stock history will be removed. This can't be undone."
                : "It disappears from the store, search, and collections. Past orders keep their details, and you can restore it later."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <Button
              variant={confirm?.kind === "delete" ? "destructive" : "default"}
              disabled={busy}
              onClick={async () => {
                if (confirm?.kind === "delete") {
                  setBusy(true);
                  const result = await deleteProductAction({ id: product.id });
                  setBusy(false);
                  if (!result.ok) return void toast.error(result.error);
                  toast.success("Deleted");
                  setConfirm(null);
                  router.push("/admin/products");
                  router.refresh();
                  return;
                }
                await setStatus("ARCHIVED", "Archived");
                setConfirm(null);
              }}
            >
              {confirm?.kind === "delete" ? "Delete" : "Archive"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
