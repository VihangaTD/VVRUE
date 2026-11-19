import { Prisma } from "@/lib/generated/prisma/client";

export type DomainErrorCode =
  | "NOT_FOUND"
  | "VALIDATION"
  | "OUT_OF_STOCK"
  | "INVALID_DISCOUNT"
  | "INVALID_TRANSITION"
  | "CONFLICT"
  | "UNAVAILABLE";

/**
 * Expected business-rule failure. Server Actions map these to user-facing
 * messages; anything else is an unexpected error and is logged.
 */
export class DomainError extends Error {
  readonly code: DomainErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: DomainErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "DomainError";
    this.code = code;
    this.details = details;
  }
}

export function isDomainError(error: unknown, code?: DomainErrorCode): error is DomainError {
  return error instanceof DomainError && (code === undefined || error.code === code);
}

/** Unique-constraint violation (Prisma P2002). */
export function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

/** Record not found for update/delete (Prisma P2025). */
export function isRecordNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}
