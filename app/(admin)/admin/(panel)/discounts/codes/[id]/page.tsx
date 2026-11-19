import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DiscountCodeForm } from "@/components/admin/discounts/discount-forms";
import { AdminPageHeader } from "@/components/admin/page-header";
import { requireAdmin, requireAdminPage } from "@/lib/auth/guards";
import {
  getDiscountForEditor,
  getPickerProducts,
  listPickerCollections,
} from "@/lib/services/admin-promotions";
import { getSetting } from "@/lib/services/settings";

export const metadata: Metadata = { title: "Edit discount code" };

const MANAGERS = ["OWNER", "ADMIN"] as const;

async function load(id: string) {
  await requireAdmin({ roles: MANAGERS });
  if (!/^[a-z0-9]{1,64}$/i.test(id)) return null;
  const discount = await getDiscountForEditor(id);
  if (!discount) return null;
  const [collections, products, shipping] = await Promise.all([
    listPickerCollections(),
    getPickerProducts(discount.values.productIds),
    getSetting("shipping"),
  ]);
  return { discount, collections, products, currency: shipping.currency };
}

export default async function EditDiscountCodePage({
  params,
}: PageProps<"/admin/discounts/codes/[id]">) {
  await requireAdminPage({ roles: MANAGERS });
  const data = await load((await params).id);
  if (!data) notFound();
  const { discount, collections, products, currency } = data;
  return (
    <div className="space-y-4">
      <AdminPageHeader
        title={discount.values.code}
        description={`Used ${discount.usageCount} time${discount.usageCount === 1 ? "" : "s"}.`}
      />
      <DiscountCodeForm
        id={discount.id}
        initial={discount.values}
        currency={currency}
        targets={{ products, collections }}
        usageCount={discount.usageCount}
      />
    </div>
  );
}
