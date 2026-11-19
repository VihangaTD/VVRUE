import type { Metadata } from "next";

import { CampaignForm } from "@/components/admin/discounts/discount-forms";
import { AdminPageHeader } from "@/components/admin/page-header";
import { requireAdmin, requireAdminPage } from "@/lib/auth/guards";
import { listPickerCollections } from "@/lib/services/admin-promotions";
import { getSetting } from "@/lib/services/settings";
import { emptyCampaign } from "@/lib/validations/discounts";

export const metadata: Metadata = { title: "New sale" };

const MANAGERS = ["OWNER", "ADMIN"] as const;

async function load() {
  await requireAdmin({ roles: MANAGERS });
  const [collections, shipping] = await Promise.all([
    listPickerCollections(),
    getSetting("shipping"),
  ]);
  return { collections, currency: shipping.currency };
}

export default async function NewSalePage() {
  await requireAdminPage({ roles: MANAGERS });
  const { collections, currency } = await load();
  return (
    <div className="space-y-4">
      <AdminPageHeader
        title="New automatic sale"
        description="Reduces prices on the store with no code. The original price is shown struck through."
      />
      <CampaignForm
        id={null}
        initial={emptyCampaign()}
        currency={currency}
        targets={{ products: [], collections }}
      />
    </div>
  );
}
