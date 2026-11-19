import { Eye } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AdminPageHeader } from "@/components/admin/page-header";
import { ProductActions } from "@/components/admin/products/product-actions";
import { ProductEditor } from "@/components/admin/products/editor/product-editor";
import { Button } from "@/components/ui/button";
import { requireAdmin, requireAdminPage } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/format/date";
import { getCloudinaryConfig } from "@/lib/media/cloudinary";
import { getProductEditorOptions, getProductForEditor } from "@/lib/services/admin-products";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Edit product" };

async function load(id: string) {
  await requireAdmin();
  if (!/^[a-z0-9]{1,64}$/i.test(id)) return null;
  const [product, options] = await Promise.all([
    getProductForEditor(id),
    getProductEditorOptions(),
  ]);
  return product ? { product, options } : null;
}

const STATUS_STYLE = {
  PUBLISHED: "border-success/30 bg-success/10 text-success",
  DRAFT: "border-border text-muted-foreground",
  ARCHIVED: "border-destructive/30 bg-destructive/10 text-destructive",
} as const;

export default async function EditProductPage({ params }: PageProps<"/admin/products/[id]/edit">) {
  await requireAdminPage();
  const data = await load((await params).id);
  if (!data) notFound();
  const { product, options } = data;

  return (
    <div className="space-y-4">
      <AdminPageHeader
        title={product.values.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                "inline-flex border px-1.5 py-0.5 text-[0.8125rem] font-medium",
                STATUS_STYLE[product.status],
              )}
            >
              {product.status.charAt(0) + product.status.slice(1).toLowerCase()}
            </span>
            {product.publishedAt ? (
              <span>First published {formatDateTime(product.publishedAt)}</span>
            ) : (
              <span>Never published</span>
            )}
            {product.orderCount > 0 ? (
              <span>
                · in {product.orderCount} order line{product.orderCount === 1 ? "" : "s"}
              </span>
            ) : null}
          </span>
        }
        actions={
          <>
            <Button asChild variant="outline" size="sm">
              <Link href={`/admin/products/${product.id}/preview`}>
                <Eye aria-hidden="true" data-icon="inline-start" /> Preview
              </Link>
            </Button>
            <ProductActions
              product={{
                id: product.id,
                name: product.values.name,
                slug: product.slug,
                status: product.status,
                hasOrders: product.orderCount > 0,
              }}
              showEdit={false}
            />
          </>
        }
      />
      <ProductEditor
        key={`${product.id}-${product.status}`}
        productId={product.id}
        initial={product.values}
        options={options}
        stock={product.variantStock}
        initialMedia={product.imageMedia}
        cloudinaryEnabled={getCloudinaryConfig() !== null}
      />
    </div>
  );
}
