import { ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { AdminPageHeader } from "@/components/admin/page-header";
import {
  CurrencyCard,
  GeneralSettingsForm,
  InventorySettingsForm,
  PaymentsSettingsForm,
  NewsletterSettingsForm,
  ReviewSettingsForm,
  SeoSettingsForm,
  ShippingSettingsForm,
  TaxSettingsForm,
} from "@/components/admin/settings/settings-forms";
import { requireAdmin, requireAdminPage } from "@/lib/auth/guards";
import { getCloudinaryConfig } from "@/lib/media/cloudinary";
import { getSettingsForAdmin } from "@/lib/services/admin-settings";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Settings" };

const MANAGERS = ["OWNER", "ADMIN"] as const;

const TABS = [
  ["general", "General"],
  ["seo", "SEO"],
  ["shipping", "Shipping"],
  ["tax", "Tax"],
  ["payments", "Payments"],
  ["inventory", "Inventory"],
  ["reviews", "Reviews"],
  ["newsletter", "Newsletter"],
  ["announcements", "Announcements"],
] as const;
type Tab = (typeof TABS)[number][0];

async function load() {
  await requireAdmin({ roles: MANAGERS });
  return getSettingsForAdmin();
}

export default async function SettingsPage({ searchParams }: PageProps<"/admin/settings">) {
  await requireAdminPage({ roles: MANAGERS });
  const requested = (await searchParams).tab;
  const tab: Tab = TABS.some(([key]) => key === requested) ? (requested as Tab) : "general";
  const { values, media, paymentKeys, currency } = await load();
  const cloudinaryEnabled = getCloudinaryConfig() !== null;

  return (
    <div className="space-y-4">
      <AdminPageHeader
        title="Settings"
        description="Store-wide configuration. Changes apply as soon as you save and are recorded in the audit log."
      />
      <nav aria-label="Settings sections" className="-mx-1 overflow-x-auto">
        <ul className="flex min-w-max gap-1 border-b border-border px-1">
          {TABS.map(([key, label]) => (
            <li key={key}>
              <Link
                href={key === "general" ? "/admin/settings" : `/admin/settings?tab=${key}`}
                aria-current={tab === key ? "page" : undefined}
                className={cn(
                  "-mb-px inline-flex h-10 items-center border-b-2 px-3 text-sm whitespace-nowrap",
                  tab === key
                    ? "border-foreground font-medium"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {tab === "general" ? (
        <>
          <GeneralSettingsForm
            initial={values.store}
            media={media}
            cloudinaryEnabled={cloudinaryEnabled}
          />
          <CurrencyCard
            current={currency.current}
            productCount={currency.productCount}
            pendingOrders={currency.pendingOrders}
          />
        </>
      ) : null}
      {tab === "seo" ? (
        <SeoSettingsForm initial={values.seo} media={media} cloudinaryEnabled={cloudinaryEnabled} />
      ) : null}
      {tab === "shipping" ? <ShippingSettingsForm initial={values.shipping} /> : null}
      {tab === "tax" ? <TaxSettingsForm initial={values.tax} /> : null}
      {tab === "payments" ? (
        <PaymentsSettingsForm initial={values.payments} keys={paymentKeys} />
      ) : null}
      {tab === "inventory" ? <InventorySettingsForm initial={values.inventory} /> : null}
      {tab === "reviews" ? <ReviewSettingsForm initial={values.reviews} /> : null}
      {tab === "newsletter" ? <NewsletterSettingsForm initial={values.newsletter} /> : null}
      {tab === "announcements" ? (
        <div className="space-y-2 border border-border bg-card p-4">
          <p className="text-sm">
            Announcement messages are edited with the rest of the storefront content, so you can
            schedule and preview them before they go live.
          </p>
          <Link
            href="/admin/content/announcements"
            className="inline-flex items-center gap-1 text-sm font-medium underline underline-offset-4"
          >
            Edit announcement messages <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </div>
      ) : null}
    </div>
  );
}
