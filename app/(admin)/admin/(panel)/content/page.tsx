import { ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { ContentNav } from "@/components/admin/content/content-nav";
import { AdminPageHeader } from "@/components/admin/page-header";
import { requireAdmin, requireAdminPage } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/format/date";
import { listContentPages } from "@/lib/services/admin-pages";
import { listDocumentStates } from "@/lib/services/cms";

export const metadata: Metadata = { title: "Content" };

const DESCRIPTIONS: Record<string, string> = {
  homepage: "Hero, product rails, collections, brand story, newsletter, and more.",
  navigation: "Header menu with submenus, and the footer link columns.",
  announcements: "Rotating messages in the strip above the header.",
  footer: "Tagline, bottom line, and payment badges.",
};

async function load() {
  await requireAdmin();
  const [documents, pages] = await Promise.all([listDocumentStates(), listContentPages()]);
  return { documents, pages };
}

export default async function ContentPage() {
  await requireAdminPage();
  const { documents, pages } = await load();
  const pageDrafts = pages.pages.filter((page) => page.hasDraft).length;

  return (
    <div className="space-y-4">
      <AdminPageHeader
        title="Content"
        description="Edit the storefront's copy and layout. Changes are saved as drafts; preview them on the real store, then publish."
      />
      <ContentNav current="overview" />
      <ul className="grid gap-3 md:grid-cols-2">
        {documents.map((doc) => (
          <li key={doc.key}>
            <Link
              href={`/admin/content/${doc.key}`}
              className="group flex h-full flex-col gap-2 border border-border bg-card p-4 transition-colors hover:border-foreground"
            >
              <span className="flex items-center justify-between gap-2">
                <span className="font-medium">{doc.label}</span>
                <ArrowRight
                  aria-hidden="true"
                  className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
                />
              </span>
              <span className="text-xs text-muted-foreground">{DESCRIPTIONS[doc.key]}</span>
              <span className="mt-auto text-xs">
                {doc.hasDraft ? (
                  <span className="text-highlight">
                    Unpublished changes
                    {doc.draftUpdatedAt ? ` · ${formatDateTime(new Date(doc.draftUpdatedAt))}` : ""}
                    {doc.draftUpdatedBy ? ` by ${doc.draftUpdatedBy}` : ""}
                  </span>
                ) : doc.publishedAt ? (
                  <span className="text-muted-foreground">
                    Live · version {doc.version} · {formatDateTime(new Date(doc.publishedAt))}
                  </span>
                ) : (
                  <span className="text-muted-foreground">Live (not edited here yet)</span>
                )}
              </span>
            </Link>
          </li>
        ))}
        <li>
          <Link
            href="/admin/content/pages"
            className="group flex h-full flex-col gap-2 border border-border bg-card p-4 transition-colors hover:border-foreground"
          >
            <span className="flex items-center justify-between gap-2">
              <span className="font-medium">Pages</span>
              <ArrowRight aria-hidden="true" className="size-4 text-muted-foreground" />
            </span>
            <span className="text-xs text-muted-foreground">
              About, Contact, FAQs, Shipping, Returns, Privacy, Terms, Size guide, and your own.
            </span>
            <span className="mt-auto text-xs text-muted-foreground">
              {pages.pages.length} page{pages.pages.length === 1 ? "" : "s"}
              {pageDrafts ? ` · ${pageDrafts} with unpublished changes` : ""}
              {pages.missing.length ? ` · ${pages.missing.length} standard page(s) missing` : ""}
            </span>
          </Link>
        </li>
      </ul>
    </div>
  );
}
