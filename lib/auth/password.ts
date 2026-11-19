import { hash, verify, type Algorithm } from "@node-rs/argon2";

/**
 * Argon2id parameters (RFC 9106 second recommended option: 64 MiB, 3 passes,
 * 4 lanes). Verification reads the parameters stored in each hash, so they
 * can be raised later without breaking existing hashes.
 *
 * No `server-only` import: the local hash CLI uses this module too.
 */
export const ARGON2_OPTIONS = {
  // Algorithm.Argon2id (a const enum, unreadable under isolatedModules).
  algorithm: 2 satisfies Algorithm,
  memoryCost: 65_536,
  timeCost: 3,
  parallelism: 4,
} as const;

export const PASSWORD_POLICY = { minLength: 12, maxLength: 128 } as const;

/** Problems with a proposed admin password, or an empty list when acceptable. */
export function checkPasswordPolicy(password: string): string[] {
  const problems: string[] = [];
  if (password.length < PASSWORD_POLICY.minLength) {
    problems.push(`Use at least ${PASSWORD_POLICY.minLength} characters.`);
  }
  if (password.length > PASSWORD_POLICY.maxLength) {
    problems.push(`Use at most ${PASSWORD_POLICY.maxLength} characters.`);
  }
  if (password.trim() !== password) problems.push("Remove leading or trailing spaces.");
  if (new Set(password).size < 5) problems.push("Use a less repetitive password.");
  return problems;
}

export function hashAdminPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

/** Constant-time verification. Malformed hashes and oversized inputs verify as false. */
export async function verifyAdminPassword(
  passwordHash: string,
  password: string,
): Promise<boolean> {
  if (password.length === 0 || password.length > 1024) return false;
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}
