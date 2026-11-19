import type { Metadata } from "next";
import Link from "next/link";

import { ContentNav } from "@/components/admin/content/content-nav";
import {
  CreateStandardPageButton,
  NewPageDialog,
} from "@/components/admin/content/new-page-dialog";
import { AdminPageHeader } from "@/components/admin/page-header";
import { requireAdmin, requireAdminPage } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/format/date";
import { listContentPages } from "@/lib/services/admin-pages";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Pages" };

async function load() {
  await requireAdmin();
  return listContentPages();
}

export default async function ContentPagesPage() {
  await requireAdminPage();
  const { pages, missing } = await load();
  return (
    <div className="space-y-4">
      <AdminPageHeader
        title="Pages"
        description="Information pages at /pages/…, built from text, FAQ, contact, and size-guide blocks."
        actions={<NewPageDialog />}
      />
      <ContentNav current="pages" />
      {missing.length > 0 ? (
        <div className="space-y-2 border border-dashed border-border p-4">
          <p className="text-sm">These standard pages don&apos;t exist yet:</p>
          <div className="flex flex-wrap gap-2">
            {missing.map((page) => (
              <CreateStandardPageButton key={page.slug} title={page.title} slug={page.slug} />
            ))}
          </div>
        </div>
      ) : null}
      <ul className="divide-y divide-border border border-border bg-card" aria-label="Pages">
        {pages.map((page) => (
          <li key={page.id} className="flex flex-wrap items-center gap-3 p-3">
            <div className="min-w-0 flex-1">
              <Link
                href={`/admin/content/pages/${page.id}`}
                className="font-medium underline-offset-4 hover:underline"
              >
                {page.title}
              </Link>
              <p className="font-mono text-xs text-muted-foreground">/pages/{page.slug}</p>
            </div>
            <span
              className={cn(
                "border px-1.5 py-0.5 text-[0.8125rem]",
                page.status === "PUBLISHED"
                  ? "border-success/30 bg-success/10 text-success"
                  : "border-border text-muted-foreground",
              )}
            >
              {page.status === "PUBLISHED" ? "Published" : "Not published"}
            </span>
            {page.hasDraft ? (
              <span className="border border-highlight/40 px-1.5 py-0.5 text-[0.8125rem] text-highlight">
                Unpublished changes
              </span>
            ) : null}
            <span className="w-full text-xs text-muted-foreground sm:w-auto">
              Updated {formatDateTime(new Date(page.updatedAt))}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
