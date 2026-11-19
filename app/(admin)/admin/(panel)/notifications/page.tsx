import { CircleAlert, CircleCheck, ExternalLink, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { RetryNotificationButton } from "@/components/admin/notifications/retry-button";
import { TestEmailForm } from "@/components/admin/notifications/test-email-form";
import { AdminPageHeader } from "@/components/admin/page-header";
import { AdminPagination } from "@/components/admin/pagination";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EMAIL_LABEL, NOTIFICATION_LABEL } from "@/lib/admin/order-timeline";
import { requireAdmin, requireAdminPage } from "@/lib/auth/guards";
import { EMAIL_TEMPLATES } from "@/lib/email/render";
import { formatDateTime } from "@/lib/format/date";
import { formatOrderNumber } from "@/lib/format/order-status";
import type { EmailStatus } from "@/lib/generated/prisma/enums";
import {
  EMAIL_STATUSES,
  emailStatusCounts,
  listContactMessages,
  listEmailLog,
  listNotificationsNeedingAttention,
  maskEmail,
} from "@/lib/services/admin-notifications";
import { getEmailHealth } from "@/lib/services/notifications";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Notifications" };

async function load(filters: Parameters<typeof listEmailLog>[0]) {
  const context = await requireAdmin();
  const since = new Date(Date.now() - 7 * 24 * 60 * 60_000);
  const [health, attention, log, counts, messages] = await Promise.all([
    getEmailHealth(),
    listNotificationsNeedingAttention(),
    listEmailLog(filters),
    emailStatusCounts(since),
    listContactMessages(),
  ]);
  return { context, health, attention, log, counts, messages };
}

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  const id = `notifications-${title.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <section aria-labelledby={id} className="space-y-3 border border-border bg-card p-4 sm:p-5">
      <div className="space-y-1">
        <h2 id={id} className="text-sm font-semibold">
          {title}
        </h2>
        {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
      </div>
      {children}
    </section>
  );
}

function Check({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  const Icon = ok ? CircleCheck : CircleAlert;
  return (
    <li className="flex gap-2 text-sm">
      <Icon
        aria-hidden="true"
        className={cn("mt-0.5 size-4 shrink-0", ok ? "text-success" : "text-warning")}
      />
      <span>
        <span className="sr-only">{ok ? "OK: " : "Needs attention: "}</span>
        {children}
      </span>
    </li>
  );
}

const STATUS_TONE: Record<EmailStatus, string> = {
  QUEUED: "text-muted-foreground",
  SENT: "text-foreground",
  DELIVERED: "text-success",
  BOUNCED: "text-destructive",
  COMPLAINED: "text-destructive",
  FAILED: "text-destructive",
};

export default async function NotificationsPage({
  searchParams,
}: PageProps<"/admin/notifications">) {
  await requireAdminPage();
  const params = await searchParams;
  const text = (key: string) =>
    typeof params[key] === "string" ? (params[key] as string).slice(0, 100) : "";
  const status = (EMAIL_STATUSES as readonly string[]).includes(text("status"))
    ? (text("status") as EmailStatus)
    : undefined;
  const { context, health, attention, log, counts, messages } = await load({
    status,
    q: text("q"),
    page: Math.max(1, Number(text("page")) || 1),
    pageSize: 25,
  });
  const domainOk = health.domain.state === "verified";

  return (
    <div className="space-y-4">
      <AdminPageHeader
        title="Notifications"
        description="Transactional emails sent with Resend: delivery, failures, retries, and the contact inbox."
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Email setup">
          <ul className="space-y-2">
            <Check ok={health.configured}>
              {health.configured
                ? `Sending from ${health.from}`
                : "Not configured: set RESEND_API_KEY and EMAIL_FROM. Emails are queued and recorded as failed until then."}
            </Check>
            <Check ok={domainOk}>Sender domain: {health.domain.detail}</Check>
            <Check ok={Boolean(health.adminRecipient)}>
              {health.adminRecipient
                ? `Store notifications go to ${health.adminRecipient}`
                : "No store notification address: set ADMIN_NOTIFICATION_EMAIL or Settings → Store → Notification email."}
            </Check>
            <Check ok={health.webhookConfigured}>
              {health.webhookConfigured
                ? "Delivery tracking webhook is configured"
                : "Delivery tracking (delivered/bounced) needs RESEND_WEBHOOK_SECRET and a webhook to /api/webhooks/resend."}
            </Check>
            {health.testRecipient ? (
              <Check ok={false}>
                Test mode: every email is redirected to {health.testRecipient}{" "}
                (EMAIL_TEST_RECIPIENT). Remove it in production.
              </Check>
            ) : null}
          </ul>
          {["OWNER", "ADMIN"].includes(context.user.role) ? (
            <div className="border-t border-border pt-3">
              <TestEmailForm defaultTo={health.adminRecipient ?? context.user.email} />
            </div>
          ) : null}
        </Section>

        <Section title="Last 7 days">
          <dl className="grid grid-cols-3 gap-3">
            {EMAIL_STATUSES.map((value) => (
              <div key={value} className="border border-border p-3">
                <dt className="eyebrow text-muted-foreground">{value.toLowerCase()}</dt>
                <dd className={cn("mt-1 font-mono text-xl tabular-nums", STATUS_TONE[value])}>
                  {counts[value] ?? 0}
                </dd>
              </div>
            ))}
          </dl>
          <div className="border-t border-border pt-3">
            <p className="mb-2 text-xs text-muted-foreground">Template previews (sample data):</p>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {Object.entries(EMAIL_TEMPLATES).map(([key, template]) => (
                <li key={key}>
                  <a
                    href={`/api/admin/emails/preview?template=${key}`}
                    target="_blank"
                    rel="noopener"
                    className="inline-flex items-center gap-1 underline-offset-4 hover:underline"
                  >
                    {template.label}
                    <ExternalLink aria-hidden="true" className="size-3" />
                    <span className="sr-only">(opens in a new tab)</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </Section>
      </div>

      <Section
        title="Needs attention"
        description="Notifications that failed (or are retrying). Retrying never resends an email that already went out."
      >
        {attention.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nothing failing. All notifications delivered.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {attention.map((event) => {
              const label = NOTIFICATION_LABEL[event.type] ?? event.type;
              return (
                <li
                  key={event.id}
                  data-notification-status={event.status}
                  className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 flex-1 space-y-0.5 text-sm">
                    <p className="font-medium">
                      {label}
                      {event.order ? (
                        <>
                          {" · "}
                          <Link
                            href={`/admin/orders/${event.order.id}`}
                            className="font-mono text-xs underline-offset-4 hover:underline"
                          >
                            {formatOrderNumber(event.order.orderNumber)}
                          </Link>
                        </>
                      ) : null}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {event.status === "FAILED"
                        ? `Failed after ${event.attempts} attempt${event.attempts === 1 ? "" : "s"}`
                        : `Retrying automatically ${formatDateTime(event.availableAt)} (attempt ${event.attempts})`}
                    </p>
                    {event.lastError ? (
                      <p className="text-xs break-words text-destructive">{event.lastError}</p>
                    ) : null}
                  </div>
                  <RetryNotificationButton eventId={event.id} label={label} />
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section title="Email log" description="Recipients are masked; open the order for details.">
        <form method="get" role="search" className="flex flex-col gap-2 sm:flex-row">
          <label htmlFor="email-q" className="sr-only">
            Search emails
          </label>
          <Input
            id="email-q"
            name="q"
            defaultValue={text("q")}
            placeholder="Recipient, subject, or template"
            className="bg-card sm:max-w-xs"
          />
          <label htmlFor="email-status" className="sr-only">
            Status
          </label>
          <select
            id="email-status"
            name="status"
            defaultValue={status ?? ""}
            className="h-10 border border-input bg-card px-2 text-sm"
          >
            <option value="">All statuses</option>
            {EMAIL_STATUSES.map((value) => (
              <option key={value} value={value}>
                {value.toLowerCase()}
              </option>
            ))}
          </select>
          <Button type="submit" variant="outline" className="h-10">
            <Search aria-hidden="true" data-icon="inline-start" /> Filter
          </Button>
        </form>
        {log.rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No emails yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {log.rows.map((email) => (
              <li
                key={email.id}
                className="grid gap-1 py-2 text-sm sm:grid-cols-[9.5rem_minmax(0,1fr)_6rem]"
              >
                <span className="text-xs text-muted-foreground">
                  {formatDateTime(email.createdAt)}
                </span>
                <span className="min-w-0">
                  <span className="block truncate">
                    {EMAIL_LABEL[email.template] ?? email.template} → {maskEmail(email.toEmail)}
                    {email.order ? (
                      <>
                        {" · "}
                        <Link
                          href={`/admin/orders/${email.order.id}`}
                          className="font-mono text-xs underline-offset-4 hover:underline"
                        >
                          {formatOrderNumber(email.order.orderNumber)}
                        </Link>
                      </>
                    ) : null}
                  </span>
                  {email.error ? (
                    <span className="block truncate text-xs text-destructive" title={email.error}>
                      {email.error}
                    </span>
                  ) : null}
                </span>
                <span className={cn("eyebrow sm:text-right", STATUS_TONE[email.status])}>
                  {email.status.toLowerCase()}
                  {email.attempts > 1 ? ` ×${email.attempts}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
        <AdminPagination
          page={log.page}
          pageCount={log.pageCount}
          total={log.total}
          pageSize={log.pageSize}
          pathname="/admin/notifications"
          searchParams={params}
        />
      </Section>

      <Section
        title="Contact messages"
        description="From the contact form. Messages are saved even when the notification email can't be sent."
      >
        {messages.length === 0 ? (
          <p className="text-sm text-muted-foreground">No messages yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {messages.map((message) => (
              <li key={message.id} className="space-y-1 py-3 text-sm">
                <p className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-medium">{message.topic}</span>
                  <span className="text-muted-foreground">
                    from {message.name} ·{" "}
                    <a
                      href={`mailto:${message.email}`}
                      className="underline-offset-4 hover:underline"
                    >
                      {message.email}
                    </a>
                  </span>
                  {message.orderNumber ? (
                    <span className="font-mono text-xs">{message.orderNumber}</span>
                  ) : null}
                  <span className="ml-auto text-xs text-muted-foreground">
                    {formatDateTime(message.createdAt)}
                  </span>
                </p>
                <p className="whitespace-pre-line text-muted-foreground">{message.message}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
