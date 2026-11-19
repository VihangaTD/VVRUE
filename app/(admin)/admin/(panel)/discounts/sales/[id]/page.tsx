import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { CampaignForm } from "@/components/admin/discounts/discount-forms";
import { AdminPageHeader } from "@/components/admin/page-header";
import { requireAdmin, requireAdminPage } from "@/lib/auth/guards";
import {
  getCampaignForEditor,
  getPickerProducts,
  listPickerCollections,
} from "@/lib/services/admin-promotions";
import { getSetting } from "@/lib/services/settings";

export const metadata: Metadata = { title: "Edit sale" };

const MANAGERS = ["OWNER", "ADMIN"] as const;

async function load(id: string) {
  await requireAdmin({ roles: MANAGERS });
  if (!/^[a-z0-9]{1,64}$/i.test(id)) return null;
  const campaign = await getCampaignForEditor(id);
  if (!campaign) return null;
  const [collections, products, shipping] = await Promise.all([
    listPickerCollections(),
    getPickerProducts(campaign.values.productIds),
    getSetting("shipping"),
  ]);
  return { campaign, collections, products, currency: shipping.currency };
}

export default async function EditSalePage({ params }: PageProps<"/admin/discounts/sales/[id]">) {
  await requireAdminPage({ roles: MANAGERS });
  const data = await load((await params).id);
  if (!data) notFound();
  const { campaign, collections, products, currency } = data;
  if (campaign.productSale) {
    return (
      <div className="space-y-4">
        <AdminPageHeader title={campaign.values.name} />
        <p className="text-sm">
          This sale belongs to one product and is edited in that product&apos;s editor (Pricing →
          Schedule a sale price).{" "}
          <Link href="/admin/discounts?tab=sales" className="underline underline-offset-4">
            Back to sales
          </Link>
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <AdminPageHeader title={campaign.values.name} />
      <CampaignForm
        id={campaign.id}
        initial={campaign.values}
        currency={currency}
        targets={{ products, collections }}
      />
    </div>
  );
}
