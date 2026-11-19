import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type * as AuthConfigModule from "@/lib/auth/config";
import type { AdminAuthConfig } from "@/lib/auth/config";
import type * as NextServerModule from "next/server";

/**
 * Drives the real login service, guards, Server Actions, and Route Handlers
 * against the test database. Only Next's request APIs (cookies/headers) and
 * the env-backed config are replaced.
 */
const h = vi.hoisted(() => ({
  config: null as AdminAuthConfig | null,
  cookies: new Map<string, string>(),
  cookieOptions: new Map<string, Record<string, unknown>>(),
  ip: "203.0.113.9",
}));

vi.mock("@/lib/auth/config", async (importOriginal) => {
  const actual = await importOriginal<typeof AuthConfigModule>();
  return { ...actual, getAdminAuthConfig: () => h.config };
});

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (h.cookies.has(name) ? { name, value: h.cookies.get(name) } : undefined),
    set: (name: string, value: string, options: Record<string, unknown>) => {
      h.cookies.set(name, value);
      h.cookieOptions.set(name, options);
    },
    delete: (arg: string | { name: string }) => {
      h.cookies.delete(typeof arg === "string" ? arg : arg.name);
    },
  }),
  headers: async () => new Headers({ "x-forwarded-for": h.ip, "user-agent": "vitest-agent" }),
}));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof NextServerModule>()),
  connection: async () => {},
}));

const { credentialFingerprint } = await import("@/lib/auth/config");
const { hashAdminPassword } = await import("@/lib/auth/password");
const { ADMIN_COOKIE_NAME, sealSessionToken } = await import("@/lib/auth/session-cookie");
const { AdminAuthError, getAdminSession, requireAdmin } = await import("@/lib/auth/guards");
const { attemptAdminLogin, LOGIN_LIMITS } = await import("@/lib/services/admin-auth");
const { createAdminSession, validateAdminSession } = await import("@/lib/services/admin-sessions");
const { loginAction, logoutAction, revokeOtherSessionsAction } =
  await import("@/lib/actions/admin-auth");
const { getAdminSecurityOverview } = await import("@/lib/admin/security");
const sessionRoute = await import("@/app/api/admin/session/route");
const { prisma } = await import("@/lib/db/prisma");

const PASSWORD = "correct horse battery staple";
const EMAIL = "owner@vv.test";
const SECRET = "integration-test-secret-0123456789abcdef";
let passwordHash = "";

const meta = (ip = "198.51.100.7") => ({ ipAddress: ip, userAgent: "vitest-agent" });
const config = (overrides: Partial<AdminAuthConfig> = {}): AdminAuthConfig => ({
  email: EMAIL,
  passwordHash,
  secret: SECRET,
  sessionVersion: "1",
  ...overrides,
});

/** Signs in through the service and stores the sealed cookie in the fake jar. */
async function signIn(cfg = config()) {
  const result = await attemptAdminLogin({ email: EMAIL, password: PASSWORD }, meta(), {
    config: cfg,
  });
  if (!result.ok) throw new Error(`sign-in failed: ${result.reason}`);
  h.cookies.set(ADMIN_COOKIE_NAME, await sealSessionToken(result.token, cfg.secret));
  return result;
}

function redirectTarget(error: unknown) {
  const digest = (error as { digest?: string }).digest ?? "";
  return digest.startsWith("NEXT_REDIRECT") ? (digest.split(";")[2] ?? null) : null;
}

const formData = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};

beforeAll(async () => {
  passwordHash = await hashAdminPassword(PASSWORD);
});

beforeEach(() => {
  h.config = config();
  h.cookies.clear();
  h.cookieOptions.clear();
});

describe("login", () => {
  it("creates a credential-bound session for the configured admin and audits it", async () => {
    const result = await attemptAdminLogin(
      { email: " Owner@VV.test ", password: PASSWORD },
      meta(),
      {
        config: config(),
      },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const admin = await prisma.adminUser.findUniqueOrThrow({ where: { email: EMAIL } });
    expect(admin).toMatchObject({ role: "OWNER", isActive: true });
    const session = await prisma.adminSession.findUniqueOrThrow({
      where: { id: result.sessionId },
    });
    expect(session.credentialFingerprint).toBe(credentialFingerprint(config()));
    expect(session.tokenHash).not.toContain(result.token);

    const audit = await prisma.adminAuditLog.findFirstOrThrow({ where: { action: "auth.login" } });
    expect(audit).toMatchObject({ adminUserId: admin.id, ipAddress: "198.51.100.7" });
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const wrongPassword = await attemptAdminLogin(
      { email: EMAIL, password: "nope nope nope" },
      meta(),
      {
        config: config(),
      },
    );
    const unknownEmail = await attemptAdminLogin(
      { email: "who@vv.test", password: PASSWORD },
      meta(),
      {
        config: config(),
      },
    );
    expect(wrongPassword).toEqual({ ok: false, reason: "invalid" });
    expect(unknownEmail).toEqual({ ok: false, reason: "invalid" });
    expect(await prisma.adminSession.count()).toBe(0);

    const failures = await prisma.adminAuditLog.findMany({
      where: { action: "auth.login_failed" },
      orderBy: { createdAt: "asc" },
    });
    expect(failures.map((row) => (row.changes as { knownEmail: boolean }).knownEmail)).toEqual([
      true,
      false,
    ]);
    // Neither the password nor the attempted email is stored.
    expect(JSON.stringify(failures)).not.toContain("nope nope nope");
    expect(JSON.stringify(failures)).not.toContain("who@vv.test");
  });

  it("locks an email after repeated failures, even for the right password, until the window passes", async () => {
    const now = new Date();
    for (let attempt = 0; attempt < LOGIN_LIMITS.perEmail.limit; attempt += 1) {
      await attemptAdminLogin({ email: EMAIL, password: `wrong-${attempt}-password` }, meta(), {
        config: config(),
        now,
      });
    }
    const blocked = await attemptAdminLogin({ email: EMAIL, password: PASSWORD }, meta(), {
      config: config(),
      now,
    });
    expect(blocked).toMatchObject({ ok: false, reason: "rate_limited" });
    expect(await prisma.adminSession.count()).toBe(0);
    expect(await prisma.adminAuditLog.count({ where: { action: "auth.login_blocked" } })).toBe(1);

    const later = new Date(now.getTime() + LOGIN_LIMITS.perEmail.windowMs + 1000);
    expect(
      (
        await attemptAdminLogin({ email: EMAIL, password: PASSWORD }, meta(), {
          config: config(),
          now: later,
        })
      ).ok,
    ).toBe(true);
  });

  it("lets no more than the limit through when guesses arrive in parallel", async () => {
    const results = await Promise.all(
      Array.from({ length: LOGIN_LIMITS.perEmail.limit * 3 }, (_, attempt) =>
        attemptAdminLogin(
          { email: EMAIL, password: `parallel-${attempt}-guess` },
          meta(`198.51.100.${attempt}`),
          { config: config() },
        ),
      ),
    );
    expect(results.filter((result) => !result.ok && result.reason === "invalid")).toHaveLength(
      LOGIN_LIMITS.perEmail.limit,
    );
    expect(results.filter((result) => !result.ok && result.reason === "rate_limited")).toHaveLength(
      LOGIN_LIMITS.perEmail.limit * 2,
    );
  });

  it("limits a single IP across many emails, and locks unknown emails the same way", async () => {
    for (let attempt = 0; attempt < LOGIN_LIMITS.perIp.limit; attempt += 1) {
      await attemptAdminLogin(
        { email: `spray-${attempt}@vv.test`, password: "x".repeat(12) },
        meta("192.0.2.1"),
        {
          config: config(),
        },
      );
    }
    expect(
      await attemptAdminLogin({ email: EMAIL, password: PASSWORD }, meta("192.0.2.1"), {
        config: config(),
      }),
    ).toMatchObject({
      reason: "rate_limited",
    });
    // Another IP is unaffected.
    expect(
      (
        await attemptAdminLogin({ email: EMAIL, password: PASSWORD }, meta("192.0.2.2"), {
          config: config(),
        })
      ).ok,
    ).toBe(true);

    // An address that isn't the admin's gets the same lockout (no account enumeration).
    for (let attempt = 0; attempt < LOGIN_LIMITS.perEmail.limit; attempt += 1) {
      await attemptAdminLogin(
        { email: "ghost@vv.test", password: "y".repeat(12) },
        meta("192.0.2.3"),
        { config: config() },
      );
    }
    expect(
      await attemptAdminLogin(
        { email: "ghost@vv.test", password: "y".repeat(12) },
        meta("192.0.2.3"),
        { config: config() },
      ),
    ).toMatchObject({ reason: "rate_limited" });
  });

  it("refuses to authenticate when credentials aren't configured", async () => {
    expect(
      await attemptAdminLogin({ email: EMAIL, password: PASSWORD }, meta(), { config: null }),
    ).toEqual({
      ok: false,
      reason: "unconfigured",
    });
  });
});

describe("sessions", () => {
  it("ends every session when the password hash, secret, email, or session version rotates", async () => {
    for (const rotated of [
      config({ passwordHash: await hashAdminPassword("a brand new passphrase") }),
      config({ sessionVersion: "2" }),
      config({ secret: `${SECRET}-rotated` }),
      config({ email: "new-owner@vv.test" }),
    ]) {
      const { token, sessionId } = await signIn();
      const result = await validateAdminSession(token, {
        fingerprint: credentialFingerprint(rotated),
      });
      expect(result).toEqual({ ok: false, reason: "rotated" });
      const row = await prisma.adminSession.findUniqueOrThrow({ where: { id: sessionId } });
      expect(row.revokedAt).not.toBeNull();
    }
  });

  it("expires after 2 idle hours, slides with activity, and caps at 12 hours", async () => {
    const admin = await prisma.adminUser.create({
      data: { email: EMAIL, name: "Owner", passwordHash, role: "OWNER" },
    });
    const start = new Date("2026-11-02T08:00:00Z");
    const fingerprint = credentialFingerprint(config());
    const at = (minutes: number) => new Date(start.getTime() + minutes * 60_000);

    const idle = await createAdminSession(admin.id, { fingerprint, now: start });
    expect((await validateAdminSession(idle.token, { fingerprint, now: at(119) })).ok).toBe(true);
    expect(
      await validateAdminSession(idle.token, { fingerprint, now: at(119 + 121) }),
    ).toMatchObject({ reason: "expired" });

    const busy = await createAdminSession(admin.id, { fingerprint, now: start });
    for (let minutes = 60; minutes < 12 * 60; minutes += 60) {
      expect((await validateAdminSession(busy.token, { fingerprint, now: at(minutes) })).ok).toBe(
        true,
      );
    }
    expect(
      await validateAdminSession(busy.token, { fingerprint, now: at(12 * 60 + 1) }),
    ).toMatchObject({
      reason: "expired",
    });
  });
});

describe("authorization", () => {
  it("rejects missing, forged, and rotated cookies everywhere", async () => {
    expect(await getAdminSession()).toBeNull();
    await expect(requireAdmin()).rejects.toBeInstanceOf(AdminAuthError);
    await expect(getAdminSecurityOverview()).rejects.toBeInstanceOf(AdminAuthError);
    expect(await revokeOtherSessionsAction({})).toMatchObject({ ok: false, code: "UNAUTHORIZED" });

    h.cookies.set(ADMIN_COOKIE_NAME, await sealSessionToken("f".repeat(43), SECRET));
    expect(await revokeOtherSessionsAction({})).toMatchObject({ ok: false, code: "UNAUTHORIZED" });
    h.cookies.set(ADMIN_COOKIE_NAME, "not-a-seal");
    expect(await getAdminSession()).toBeNull();

    await signIn();
    expect(await getAdminSession()).not.toBeNull();
    h.config = config({ sessionVersion: "rotated" });
    expect(await getAdminSession()).toBeNull();
    expect(
      await prisma.adminAuditLog.count({ where: { action: "auth.session_invalidated" } }),
    ).toBe(1);
  });

  it("runs admin actions for a valid session and audits the change", async () => {
    await signIn();
    const other = await signIn();
    expect(await prisma.adminSession.count({ where: { revokedAt: null } })).toBe(2);

    const result = await revokeOtherSessionsAction({});
    expect(result).toEqual({ ok: true, data: { revoked: 1 } });
    // The caller's session survives; the other one is revoked.
    expect(
      await prisma.adminSession.findUniqueOrThrow({ where: { id: other.sessionId } }),
    ).toMatchObject({
      revokedAt: null,
    });
    const audit = await prisma.adminAuditLog.findFirstOrThrow({
      where: { action: "auth.sessions_revoked" },
    });
    expect(audit.adminUserId).not.toBeNull();
    expect(audit.ipAddress).toBe(h.ip);
  });

  it("enforces roles", async () => {
    const staff = await prisma.adminUser.create({
      data: { email: "staff@vv.test", name: "Staff", passwordHash: "x", role: "STAFF" },
    });
    const { token } = await createAdminSession(staff.id, {
      fingerprint: credentialFingerprint(config()),
    });
    h.cookies.set(ADMIN_COOKIE_NAME, await sealSessionToken(token, SECRET));
    await expect(requireAdmin()).resolves.toMatchObject({ user: { role: "STAFF" } });
    await expect(requireAdmin({ roles: ["OWNER"] })).rejects.toMatchObject({ status: 403 });
  });

  it("protects the admin API: 401 signed out, same-origin writes only", async () => {
    const url = "http://localhost:3000/api/admin/session";
    expect((await sessionRoute.GET(new Request(url))).status).toBe(401);

    await signIn();
    const me = await sessionRoute.GET(new Request(url));
    expect(me.status).toBe(200);
    expect(me.headers.get("cache-control")).toBe("no-store");
    const body = (await me.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ user: { email: EMAIL, role: "OWNER" } });
    expect(JSON.stringify(body)).not.toMatch(/argon2|passwordHash|token/i);

    const noOrigin = await sessionRoute.DELETE(
      new Request(url, { method: "DELETE", headers: { host: "localhost:3000" } }),
    );
    expect(noOrigin.status).toBe(403);
    const crossSite = await sessionRoute.DELETE(
      new Request(url, {
        method: "DELETE",
        headers: { host: "localhost:3000", origin: "https://evil.example" },
      }),
    );
    expect(crossSite.status).toBe(403);
    expect(await prisma.adminSession.count({ where: { revokedAt: null } })).toBe(1);

    const sameSite = await sessionRoute.DELETE(
      new Request(url, {
        method: "DELETE",
        headers: { host: "localhost:3000", origin: "http://localhost:3000" },
      }),
    );
    expect(sameSite.status).toBe(204);
    expect(await prisma.adminSession.count({ where: { revokedAt: null } })).toBe(0);
  });
});

describe("login and logout actions", () => {
  const initial = { error: null, email: "", attempt: 0 };

  it("returns one generic error and never sets a cookie on failure", async () => {
    const wrong = await loginAction(
      initial,
      formData({ email: EMAIL, password: "wrong password!" }),
    );
    const unknown = await loginAction(
      initial,
      formData({ email: "nobody@vv.test", password: PASSWORD }),
    );
    expect(wrong.error).toBe("Incorrect email or password.");
    expect(unknown.error).toBe(wrong.error);
    expect(wrong).not.toHaveProperty("password");
    expect(h.cookies.size).toBe(0);
  });

  it("sets a secure session cookie and redirects only to safe admin paths", async () => {
    let target: string | null = null;
    try {
      await loginAction(
        initial,
        formData({ email: EMAIL, password: PASSWORD, next: "//evil.example" }),
      );
    } catch (error) {
      target = redirectTarget(error);
    }
    expect(target).toBe("/admin/dashboard");
    expect(h.cookieOptions.get(ADMIN_COOKIE_NAME)).toMatchObject({
      httpOnly: true,
      sameSite: "strict",
      path: "/",
    });
    expect(await getAdminSession()).not.toBeNull();

    try {
      await logoutAction();
    } catch (error) {
      target = redirectTarget(error);
    }
    expect(target).toBe("/admin/login?signedOut=1");
    expect(h.cookies.has(ADMIN_COOKIE_NAME)).toBe(false);
    expect(await prisma.adminSession.count({ where: { revokedAt: null } })).toBe(0);
    expect(await prisma.adminAuditLog.count({ where: { action: "auth.logout" } })).toBe(1);
  });
});
