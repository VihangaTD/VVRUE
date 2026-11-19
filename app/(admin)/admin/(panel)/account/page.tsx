import { KeyRound, Monitor, ShieldCheck, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";

import { AdminPageHeader } from "@/components/admin/page-header";
import { RevokeSessionsButton } from "@/components/admin/revoke-sessions-button";
import { getAdminSecurityOverview } from "@/lib/admin/security";
import { requireAdminPage } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/format/date";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Account & security" };

const EVENT_LABELS: Record<string, string> = {
  "auth.login": "Signed in",
  "auth.logout": "Signed out",
  "auth.login_failed": "Failed sign-in",
  "auth.login_blocked": "Sign-in blocked (rate limit)",
  "auth.sessions_revoked": "Other sessions signed out",
  "auth.session_invalidated": "Session ended (credentials rotated)",
};

const WARNING_EVENTS = new Set(["auth.login_failed", "auth.login_blocked"]);

function describeDevice(userAgent: string | null) {
  if (!userAgent) return "Unknown device";
  const browser = /Edg\//.test(userAgent)
    ? "Edge"
    : /Chrome\//.test(userAgent)
      ? "Chrome"
      : /Firefox\//.test(userAgent)
        ? "Firefox"
        : /Safari\//.test(userAgent)
          ? "Safari"
          : "Browser";
  const os = /iPhone|iPad/.test(userAgent)
    ? "iOS"
    : /Android/.test(userAgent)
      ? "Android"
      : /Mac OS X/.test(userAgent)
        ? "macOS"
        : /Windows/.test(userAgent)
          ? "Windows"
          : /Linux/.test(userAgent)
            ? "Linux"
            : "";
  return os ? `${browser} on ${os}` : browser;
}

export default async function AdminAccountPage() {
  await requireAdminPage();
  const overview = await getAdminSecurityOverview();

  return (
    <div className="space-y-8">
      <AdminPageHeader
        title="Account & security"
        description={`Signed in as ${overview.user.email}. If idle, this session ends at ${formatDateTime(overview.expiresAt)}; every session ends 12 hours after sign-in.`}
      />

      <div className="grid gap-6 xl:grid-cols-2">
        <section
          aria-labelledby="sessions-title"
          className="space-y-4 border border-border bg-card p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="sessions-title" className="flex items-center gap-2 text-sm font-medium">
              <Monitor aria-hidden="true" className="size-4" />
              Active sessions
            </h2>
            <RevokeSessionsButton disabled={overview.sessions.length <= 1} />
          </div>
          <ul className="divide-y divide-border">
            {overview.sessions.map((session) => (
              <li key={session.id} className="flex items-start justify-between gap-4 py-3 text-sm">
                <div>
                  <p>
                    {describeDevice(session.userAgent)}
                    {session.id === overview.currentSessionId ? (
                      <span className="eyebrow ml-2 text-success">This device</span>
                    ) : null}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {session.ipAddress ?? "Unknown IP"} · signed in{" "}
                    {formatDateTime(session.createdAt)}
                  </p>
                </div>
                <p className="shrink-0 text-xs text-muted-foreground">
                  Active {formatDateTime(session.lastActiveAt)}
                </p>
              </li>
            ))}
          </ul>
        </section>

        <section
          aria-labelledby="activity-title"
          className="space-y-4 border border-border bg-card p-6"
        >
          <h2 id="activity-title" className="flex items-center gap-2 text-sm font-medium">
            <ShieldCheck aria-hidden="true" className="size-4" />
            Recent security activity
          </h2>
          {overview.events.length === 0 ? (
            <p className="text-sm text-muted-foreground">No activity recorded yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {overview.events.map((event) => (
                <li key={event.id} className="flex items-start justify-between gap-4 py-3 text-sm">
                  <p
                    className={cn(
                      "flex items-center gap-2",
                      WARNING_EVENTS.has(event.action) && "text-highlight",
                    )}
                  >
                    {WARNING_EVENTS.has(event.action) ? (
                      <TriangleAlert aria-hidden="true" className="size-3.5" />
                    ) : null}
                    {EVENT_LABELS[event.action] ?? event.summary ?? event.action}
                  </p>
                  <p className="shrink-0 text-right text-xs text-muted-foreground">
                    {event.ipAddress ?? "—"}
                    <br />
                    {formatDateTime(event.createdAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section
        aria-labelledby="rotate-title"
        className="flex gap-3 border border-dashed border-border p-6 text-sm"
      >
        <KeyRound aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="space-y-1">
          <h2 id="rotate-title" className="font-medium">
            Rotating credentials
          </h2>
          <p className="text-muted-foreground">
            Generate a new hash with{" "}
            <code className="font-mono text-xs">pnpm admin:hash-password</code> and update{" "}
            <code className="font-mono text-xs">ADMIN_PASSWORD_HASH</code>, or bump{" "}
            <code className="font-mono text-xs">ADMIN_SESSION_VERSION</code>. Every existing session
            ends on its next request.
          </p>
        </div>
      </section>
    </div>
  );
}
