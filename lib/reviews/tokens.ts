import "server-only";

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { env } from "@/lib/env";

/**
 * Review invitation tokens: `<invitationId>.<HMAC-SHA256(id.nonce)>`, signed
 * with a key derived from REVIEW_TOKEN_SECRET (or AUTH_SECRET). The database
 * stores only the id and a random nonce, so a database leak can't mint
 * tokens, and the same link can be rebuilt for an email retry. Expiry and
 * single use are enforced by the invitation row (expiresAt, usedAt).
 */

const TOKEN_PATTERN = /^([a-z0-9]{10,40})\.([A-Za-z0-9_-]{43})$/;

function signingKey() {
  const secret = env.REVIEW_TOKEN_SECRET ?? env.AUTH_SECRET;
  if (!secret) return null;
  // Key-derivation context kept from before the VVRUE rebrand: changing it would void review links already emailed.
  return createHmac("sha256", secret).update("vv/review-invitation/v1").digest();
}

export function isReviewTokenConfigured() {
  return signingKey() !== null;
}

export function newInvitationNonce() {
  return randomBytes(18).toString("base64url");
}

function mac(key: Buffer, id: string, nonce: string) {
  return createHmac("sha256", key).update(`${id}.${nonce}`).digest("base64url");
}

export function signReviewToken(id: string, nonce: string) {
  const key = signingKey();
  if (!key) throw new Error("Set REVIEW_TOKEN_SECRET (or AUTH_SECRET) to send review invitations");
  return `${id}.${mac(key, id, nonce)}`;
}

/** The invitation id in a well-formed token (not yet verified), or null. */
export function parseReviewToken(token: unknown) {
  if (typeof token !== "string" || token.length > 120) return null;
  const match = TOKEN_PATTERN.exec(token);
  return match ? { id: match[1]!, signature: match[2]! } : null;
}

/** Constant-time check of a token's signature against the invitation's nonce. */
export function verifyReviewToken(token: { id: string; signature: string }, nonce: string) {
  const key = signingKey();
  if (!key) return false;
  const expected = Buffer.from(mac(key, token.id, nonce));
  const actual = Buffer.from(token.signature);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
