import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { CampaignList, DiscountCodeList } from "@/components/admin/discounts/discount-lists";
import { AdminPageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { requireAdmin, requireAdminPage } from "@/lib/auth/guards";
import { listCampaigns, listDiscountCodes } from "@/lib/services/admin-promotions";
import { getSetting } from "@/lib/services/settings";
import { cn } from "@/lib/utils";
import { STACKING_RULES } from "@/lib/validations/discounts";

export const metadata: Metadata = { title: "Discounts" };

const MANAGERS = ["OWNER", "ADMIN"] as const;

async function load() {
  await requireAdmin({ roles: MANAGERS });
  const [codes, campaigns, shipping] = await Promise.all([
    listDiscountCodes(),
    listCampaigns(),
    getSetting("shipping"),
  ]);
  return { codes, campaigns, currency: shipping.currency };
}

export default async function DiscountsPage({ searchParams }: PageProps<"/admin/discounts">) {
  await requireAdminPage({ roles: MANAGERS });
  const tab = (await searchParams).tab === "sales" ? "sales" : "codes";
  const { codes, campaigns, currency } = await load();

  return (
    <div className="space-y-4">
      <AdminPageHeader
        title="Discounts"
        description="Codes shoppers enter at checkout, and automatic sales that reduce prices on the store."
        actions={
          <Button asChild>
            <Link
              href={tab === "sales" ? "/admin/discounts/sales/new" : "/admin/discounts/codes/new"}
            >
              <Plus aria-hidden="true" data-icon="inline-start" />
              {tab === "sales" ? "New sale" : "New code"}
            </Link>
          </Button>
        }
      />
      <nav aria-label="Discount types" className="flex gap-1 border-b border-border">
        {(
          [
            ["codes", `Codes (${codes.length})`, "/admin/discounts"],
            ["sales", `Automatic sales (${campaigns.length})`, "/admin/discounts?tab=sales"],
          ] as const
        ).map(([value, label, href]) => (
          <Link
            key={value}
            href={href}
            aria-current={tab === value ? "page" : undefined}
            className={cn(
              "-mb-px inline-flex h-10 items-center border-b-2 px-3 text-sm",
              tab === value
                ? "border-foreground font-medium"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </Link>
        ))}
      </nav>
      {tab === "codes" ? (
        <DiscountCodeList rows={codes} currency={currency} />
      ) : (
        <CampaignList rows={campaigns} currency={currency} />
      )}
      <details className="border border-border bg-card p-4">
        <summary className="cursor-pointer text-sm font-medium">How discounts combine</summary>
        <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
          {STACKING_RULES.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ol>
      </details>
    </div>
  );
}
