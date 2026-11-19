// @vitest-environment node
import { describe, expect, it } from "vitest";

import { credentialFingerprint, type AdminAuthConfig } from "@/lib/auth/config";
import { checkPasswordPolicy, hashAdminPassword, verifyAdminPassword } from "@/lib/auth/password";
import { ADMIN_HOME, safeAdminNext } from "@/lib/auth/redirect";
import {
  ADMIN_COOKIE_NAME,
  adminCookieOptions,
  sealSessionToken,
  unsealSessionToken,
} from "@/lib/auth/session-cookie";
import { normalizePasswordHash } from "@/lib/env";

const SECRET = "unit-test-secret-that-is-long-enough-123";
const TOKEN = "t".repeat(43);

describe("password hashing", () => {
  it("produces Argon2id hashes that verify only the right password", async () => {
    const hash = await hashAdminPassword("correct horse battery staple");
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=4\$/);
    expect(await verifyAdminPassword(hash, "correct horse battery staple")).toBe(true);
    expect(await verifyAdminPassword(hash, "correct horse battery stapl")).toBe(false);
    // A fresh salt every time.
    expect(await hashAdminPassword("correct horse battery staple")).not.toBe(hash);
  });

  it("treats malformed hashes, empty, and oversized passwords as failures", async () => {
    expect(await verifyAdminPassword("not-a-hash", "anything")).toBe(false);
    const hash = await hashAdminPassword("correct horse battery staple");
    expect(await verifyAdminPassword(hash, "")).toBe(false);
    expect(await verifyAdminPassword(hash, "x".repeat(2000))).toBe(false);
  });

  it("enforces the local password policy", () => {
    expect(checkPasswordPolicy("short")).toHaveLength(1);
    expect(checkPasswordPolicy("aaaaaaaaaaaaaaaa")).toEqual(["Use a less repetitive password."]);
    expect(checkPasswordPolicy(" padded password ")).toContain(
      "Remove leading or trailing spaces.",
    );
    expect(checkPasswordPolicy("correct horse battery staple")).toEqual([]);
  });

  it("accepts $-escaped hashes from .env files", () => {
    const raw = "$argon2id$v=19$m=65536,t=3,p=4$c2FsdA$aGFzaA";
    expect(normalizePasswordHash(raw.replace(/\$/g, "\\$"))).toBe(raw);
    expect(normalizePasswordHash(` ${raw} `)).toBe(raw);
  });
});

describe("session cookie", () => {
  it("is HttpOnly, SameSite=Strict, path-scoped, and time-limited", () => {
    expect(adminCookieOptions).toMatchObject({ httpOnly: true, sameSite: "strict", path: "/" });
    expect(adminCookieOptions.maxAge).toBe(12 * 60 * 60);
    // Secure + __Host- prefix are production-only (browsers reject them over http).
    expect(ADMIN_COOKIE_NAME).toBe("vv_admin");
  });

  it("seals the token so it can't be read or forged", async () => {
    const sealed = await sealSessionToken(TOKEN, SECRET);
    expect(sealed).not.toContain(TOKEN);
    expect(await unsealSessionToken(sealed, SECRET)).toBe(TOKEN);

    const tampered = `${sealed.slice(0, -4)}AAAA`;
    expect(await unsealSessionToken(tampered, SECRET)).toBeNull();
    expect(await unsealSessionToken(sealed, `${SECRET}-rotated`)).toBeNull();
    expect(await unsealSessionToken("garbage", SECRET)).toBeNull();
    expect(await unsealSessionToken(sealed, undefined)).toBeNull();
    expect(await unsealSessionToken(undefined, SECRET)).toBeNull();
  });
});

describe("credential fingerprint", () => {
  const base: AdminAuthConfig = {
    email: "owner@vv.test",
    passwordHash: "$argon2id$v=19$m=65536,t=3,p=4$c2FsdA$aGFzaA",
    secret: SECRET,
    sessionVersion: "1",
  };

  it("changes when any credential or the session version rotates", () => {
    const original = credentialFingerprint(base);
    expect(credentialFingerprint({ ...base })).toBe(original);
    for (const rotated of [
      { ...base, email: "new@vv.test" },
      { ...base, passwordHash: `${base.passwordHash}x` },
      { ...base, secret: `${SECRET}-2` },
      { ...base, sessionVersion: "2" },
    ]) {
      expect(credentialFingerprint(rotated)).not.toBe(original);
    }
  });
});

describe("post-login redirect", () => {
  it("allows admin paths only, never external or login targets", () => {
    expect(safeAdminNext("/admin/orders?status=PAID")).toBe("/admin/orders?status=PAID");
    expect(safeAdminNext("/admin")).toBe(ADMIN_HOME);
    for (const unsafe of [
      undefined,
      "",
      "https://evil.example/admin",
      "//evil.example",
      "/admin//evil.example",
      "/\\evil.example",
      "/admin\\..\\x",
      "/shop",
      "/administrator",
      "/admin/login",
      "/admin/login?next=/admin",
      "/admin/\u0000x",
    ]) {
      expect(safeAdminNext(unsafe)).toBe(ADMIN_HOME);
    }
  });
});
