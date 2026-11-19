import "server-only";

import { requireAdmin } from "@/lib/auth/guards";
import { listRecentAuthEvents } from "@/lib/services/admin-auth";
import { listActiveAdminSessions } from "@/lib/services/admin-sessions";

/**
 * Data for the dashboard security panel. Authorizes itself (Data Access
 * Layer): it never trusts that a layout already checked.
 */
export async function getAdminSecurityOverview() {
  const context = await requireAdmin();
  const [sessions, events] = await Promise.all([
    listActiveAdminSessions(context.user.id),
    listRecentAuthEvents(8),
  ]);
  return {
    user: context.user,
    currentSessionId: context.sessionId,
    expiresAt: context.expiresAt,
    sessions,
    events,
  };
}
