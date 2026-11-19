import { Download, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { AdminPageHeader } from "@/components/admin/page-header";
import { AdminPagination } from "@/components/admin/pagination";
import { UnsubscribeButton } from "@/components/admin/subscribers/unsubscribe-button";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requireAdmin, requireAdminPage } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/format/date";
import { listSubscribers, type SubscriberFilters } from "@/lib/services/newsletter";
import { getSetting } from "@/lib/services/settings";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Subscribers" };

const MANAGERS = ["OWNER", "ADMIN"] as const;
const STATUSES = ["SUBSCRIBED", "PENDING", "UNSUBSCRIBED"] as const;
const STATUS_LABEL = {
  SUBSCRIBED: "Subscribed",
  PENDING: "Awaiting confirmation",
  UNSUBSCRIBED: "Unsubscribed",
} as const;

async function load(filters: SubscriberFilters) {
  const context = await requireAdmin();
  const [data, newsletter] = await Promise.all([
    listSubscribers(filters),
    getSetting("newsletter"),
  ]);
  return { data, newsletter, role: context.user.role };
}

export default async function SubscribersPage({ searchParams }: PageProps<"/admin/subscribers">) {
  await requireAdminPage();
  const params = await searchParams;
  const text = (key: string) =>
    typeof params[key] === "string" ? (params[key] as string).slice(0, 100) : "";
  const status = STATUSES.find((value) => value === text("status"));
  const q = text("q") || undefined;
  const { data, newsletter, role } = await load({
    status,
    q,
    page: Math.max(1, Number(text("page")) || 1),
    pageSize: 50,
  });
  const canManage = (MANAGERS as readonly string[]).includes(role);
  const exportQuery = new URLSearchParams({
    ...(status ? { status } : {}),
    ...(q ? { q } : {}),
  }).toString();

  return (
    <div className="space-y-4">
      <AdminPageHeader
        title="Subscribers"
        description={`Newsletter signups with their consent record. ${
          newsletter.doubleOptIn
            ? "Double opt-in is on: people are added once they confirm by email."
            : "Double opt-in is off (Settings → Newsletter)."
        } Buying something never subscribes anyone.`}
        actions={
          canManage ? (
            <Button asChild variant="outline" size="sm">
              <a
                href={`/api/admin/subscribers/export${exportQuery ? `?${exportQuery}` : ""}`}
                download
              >
                <Download aria-hidden="true" data-icon="inline-start" /> Export CSV
              </a>
            </Button>
          ) : null
        }
      />
      <dl className="grid grid-cols-3 gap-3">
        {STATUSES.map((value) => (
          <div key={value} className="border border-border bg-card p-3">
            <dt className="eyebrow text-muted-foreground">{STATUS_LABEL[value]}</dt>
            <dd className="mt-1 font-mono text-xl tabular-nums">{data.counts[value] ?? 0}</dd>
          </div>
        ))}
      </dl>
      <form
        method="get"
        role="search"
        aria-label="Filter subscribers"
        className="flex flex-col gap-2 sm:flex-row"
      >
        <label htmlFor="subscribers-q" className="sr-only">
          Search by email
        </label>
        <Input
          id="subscribers-q"
          name="q"
          defaultValue={q}
          placeholder="Search by email"
          className="bg-card sm:max-w-xs"
        />
        <label htmlFor="subscribers-status" className="sr-only">
          Status
        </label>
        <select
          id="subscribers-status"
          name="status"
          defaultValue={status ?? ""}
          className="h-10 border border-input bg-card px-2 text-sm"
        >
          <option value="">All statuses</option>
          {STATUSES.map((value) => (
            <option key={value} value={value}>
              {STATUS_LABEL[value]}
            </option>
          ))}
        </select>
        <Button type="submit" variant="outline" className="h-10">
          <Search aria-hidden="true" data-icon="inline-start" /> Filter
        </Button>
        {status || q ? (
          <Button asChild variant="ghost" className="h-10">
            <Link href="/admin/subscribers">Clear</Link>
          </Button>
        ) : null}
      </form>
      {data.rows.length === 0 ? (
        <EmptyState
          title={status || q ? "No matching subscribers" : "No subscribers yet"}
          description={
            status || q ? "Try another search." : "Signups from the newsletter form appear here."
          }
          className="py-10"
        />
      ) : (
        <div className="overflow-x-auto border border-border bg-card">
          <table className="w-full text-sm">
            <caption className="sr-only">Subscribers</caption>
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th scope="col" className="px-3 py-2 font-medium">
                  Email
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Status
                </th>
                <th scope="col" className="hidden px-3 py-2 font-medium md:table-cell">
                  Source
                </th>
                <th scope="col" className="hidden px-3 py-2 font-medium md:table-cell">
                  Consent
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row) => (
                <tr key={row.id} className="border-b border-border last:border-0">
                  <td className="max-w-56 truncate px-3 py-2">{row.email}</td>
                  <td className="px-3 py-2">
                    <span
                      className={cn(
                        "eyebrow",
                        row.status === "SUBSCRIBED" && "text-success",
                        row.status === "PENDING" && "text-warning",
                        row.status === "UNSUBSCRIBED" && "text-muted-foreground",
                      )}
                    >
                      {STATUS_LABEL[row.status]}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {row.status === "UNSUBSCRIBED" && row.unsubscribedAt
                        ? formatDateTime(row.unsubscribedAt)
                        : row.confirmedAt
                          ? `Confirmed ${formatDateTime(row.confirmedAt)}`
                          : formatDateTime(row.createdAt)}
                    </span>
                  </td>
                  <td className="hidden px-3 py-2 text-muted-foreground md:table-cell">
                    {row.source ?? "—"}
                  </td>
                  <td className="hidden px-3 py-2 text-xs text-muted-foreground md:table-cell">
                    {formatDateTime(row.consentAt)}
                    {row.consentVersion ? ` · ${row.consentVersion}` : ""}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {canManage && row.status !== "UNSUBSCRIBED" ? (
                      <UnsubscribeButton id={row.id} email={row.email} />
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <AdminPagination
        page={data.page}
        pageCount={data.pageCount}
        total={data.total}
        pageSize={data.pageSize}
        pathname="/admin/subscribers"
        searchParams={params}
      />
    </div>
  );
}
