import type { z } from "zod";

/**
 * Uniform return shape for Server Actions so forms can render success,
 * field-level errors, and general failures without guessing.
 */
export type ActionResult<TData = undefined> =
  | { ok: true; data: TData; message?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string[] | undefined> };

export function actionSuccess<TData>(data: TData, message?: string): ActionResult<TData> {
  return { ok: true, data, message };
}

export function actionError(
  error: string,
  fieldErrors?: Record<string, string[] | undefined>,
): ActionResult<never> {
  return { ok: false, error, fieldErrors };
}

/** Converts a failed Zod parse into an ActionResult with per-field messages. */
export function actionValidationError(error: z.ZodError): ActionResult<never> {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "_form";
    (fieldErrors[key] ??= []).push(issue.message);
  }
  return actionError("Please fix the highlighted fields.", fieldErrors);
}
