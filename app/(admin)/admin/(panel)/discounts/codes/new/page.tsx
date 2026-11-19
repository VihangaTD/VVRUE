import type { Metadata } from "next";

import { DiscountCodeForm } from "@/components/admin/discounts/discount-forms";
import { AdminPageHeader } from "@/components/admin/page-header";
import { requireAdmin, requireAdminPage } from "@/lib/auth/guards";
import { listPickerCollections } from "@/lib/services/admin-promotions";
import { getSetting } from "@/lib/services/settings";
import { EMPTY_DISCOUNT } from "@/lib/validations/discounts";

export const metadata: Metadata = { title: "New discount code" };

const MANAGERS = ["OWNER", "ADMIN"] as const;

async function load() {
  await requireAdmin({ roles: MANAGERS });
  const [collections, shipping] = await Promise.all([
    listPickerCollections(),
    getSetting("shipping"),
  ]);
  return { collections, currency: shipping.currency };
}

export default async function NewDiscountCodePage() {
  await requireAdminPage({ roles: MANAGERS });
  const { collections, currency } = await load();
  return (
    <div className="space-y-4">
      <AdminPageHeader title="New discount code" />
      <DiscountCodeForm
        id={null}
        initial={EMPTY_DISCOUNT}
        currency={currency}
        targets={{ products: [], collections }}
      />
    </div>
  );
}
