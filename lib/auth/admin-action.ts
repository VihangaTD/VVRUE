import "server-only";

import type { z } from "zod";

import { logger } from "@/lib/observability/logger";
import { AdminAuthError, getRequestMeta, requireAdmin, type AdminContext } from "@/lib/auth/guards";
import type { AdminRole } from "@/lib/generated/prisma/enums";
import { logAdminAction, type AuditEntry } from "@/lib/services/audit";
import { isDomainError } from "@/lib/services/errors";

export type AdminActionResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      error: string;
      /** CONFLICT: someone else changed the data first; reload before retrying. */
      code: "UNAUTHORIZED" | "FORBIDDEN" | "VALIDATION" | "CONFLICT" | "FAILED";
      fieldErrors?: Record<string, string>;
    };

type AuditInput = Omit<AuditEntry, "adminUserId" | "ipAddress" | "userAgent">;

/**
 * Wraps an admin Server Action body:
 *  1. authorizes the caller (session + optional roles) on every call;
 *  2. validates input with Zod;
 *  3. runs the handler, giving it an `audit()` helper bound to the admin;
 *  4. maps failures to a typed result without leaking internals.
 *
 * Use it for every mutation under /admin; the module exporting it must still
 * start with "use server".
 */
export function adminAction<Schema extends z.ZodType, Result>(
  schema: Schema,
  handler: (
    input: z.output<Schema>,
    tools: { context: AdminContext; audit: (entry: AuditInput) => Promise<void> },
  ) => Promise<Result>,
  options: { roles?: readonly AdminRole[] } = {},
) {
  return async (raw: unknown): Promise<AdminActionResult<Result>> => {
    let context: AdminContext;
    try {
      context = await requireAdmin({ roles: options.roles });
    } catch (error) {
      if (error instanceof AdminAuthError && error.status === 403) {
        return { ok: false, code: "FORBIDDEN", error: "You don't have permission to do that." };
      }
      return { ok: false, code: "UNAUTHORIZED", error: "Your session has ended. Sign in again." };
    }

    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) fieldErrors[issue.path.join(".")] ??= issue.message;
      return { ok: false, code: "VALIDATION", error: "Check the highlighted fields.", fieldErrors };
    }

    const meta = await getRequestMeta();
    const audit = async (entry: AuditInput) => {
      await logAdminAction({ ...entry, adminUserId: context.user.id, ...meta });
    };
    try {
      return { ok: true, data: await handler(parsed.data, { context, audit }) };
    } catch (error) {
      if (isDomainError(error)) {
        const field = typeof error.details?.field === "string" ? error.details.field : null;
        const many = error.details?.fieldErrors;
        const fieldErrors =
          many && typeof many === "object"
            ? (many as Record<string, string>)
            : field
              ? { [field]: error.message }
              : undefined;
        return {
          ok: false,
          code:
            error.code === "VALIDATION"
              ? "VALIDATION"
              : error.code === "CONFLICT"
                ? "CONFLICT"
                : "FAILED",
          error: error.message,
          ...(fieldErrors ? { fieldErrors } : {}),
        };
      }
      logger.error("[admin action]", error);
      return { ok: false, code: "FAILED", error: "Something went wrong. Nothing was changed." };
    }
  };
}
