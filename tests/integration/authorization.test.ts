import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";

import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as AuthConfigModule from "@/lib/auth/config";
import type { AdminAuthConfig } from "@/lib/auth/config";
import type * as NextServerModule from "next/server";

/**
 * Unauthorized access sweep: every admin API route and every admin Server
 * Action is called without a session (and owner/admin-only ones as staff)
 * and must refuse, before doing anything. New endpoints are picked up
 * automatically.
 */
const h = vi.hoisted(() => ({
  auth: null as AdminAuthConfig | null,
  cookies: new Map<string, string>(),
}));
vi.mock("@/lib/auth/config", async (importOriginal) => ({
  ...(await importOriginal<typeof AuthConfigModule>()),
  getAdminAuthConfig: () => h.auth,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (h.cookies.has(name) ? { name, value: h.cookies.get(name) } : undefined),
    set: (name: string, value: string) => void h.cookies.set(name, value),
    delete: (name: string) => void h.cookies.delete(name),
  }),
  headers: async () =>
    new Headers({
      host: "localhost:3000",
      "x-forwarded-for": "203.0.113.99",
      "user-agent": "vitest",
    }),
  draftMode: async () => ({ isEnabled: false, enable: () => {}, disable: () => {} }),
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof NextServerModule>()),
  connection: async () => {},
}));
vi.mock("next/cache", () => ({
  updateTag: vi.fn(),
  revalidateTag: vi.fn(),
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
}));

const { credentialFingerprint } = await import("@/lib/auth/config");
const { ADMIN_COOKIE_NAME, sealSessionToken } = await import("@/lib/auth/session-cookie");
const { createAdminSession } = await import("@/lib/services/admin-sessions");
const { prisma } = await import("@/lib/db/prisma");

const root = process.cwd();
const PUBLIC_ADMIN_ACTIONS = new Set(["loginAction", "logoutAction"]);

function files(dir: string, match: RegExp): string[] {
  const out: string[] = [];
  const walk = (current: string) => {
    for (const name of readdirSync(current)) {
      const path = join(current, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (match.test(path)) out.push(path);
    }
  };
  walk(join(root, dir));
  return out;
}

async function load(path: string) {
  return (await import(pathToFileURL(path).href)) as Record<string, unknown>;
}

function request(method: string, path: string) {
  return new Request(`http://localhost:3000${path}`, {
    method,
    headers: {
      origin: "http://localhost:3000",
      host: "localhost:3000",
      "content-type": "application/json",
    },
    ...(method === "GET" || method === "HEAD" ? {} : { body: "{}" }),
  });
}

async function signIn(role: "STAFF" | "OWNER") {
  h.auth = {
    email: "owner@vv.test",
    passwordHash: "$argon2id$v=19$m=65536,t=3,p=4$c2FsdA$aGFzaA",
    secret: "integration-authorization-secret-0123456789",
    sessionVersion: "1",
  };
  const admin = await prisma.adminUser.create({
    data: {
      email: `${role.toLowerCase()}-${Date.now()}@vv.test`,
      name: role,
      passwordHash: "x",
      role,
    },
  });
  const { token } = await createAdminSession(admin.id, {
    fingerprint: credentialFingerprint(h.auth),
  });
  h.cookies.set(ADMIN_COOKIE_NAME, await sealSessionToken(token, h.auth.secret));
}

beforeEach(() => {
  h.cookies.clear();
  h.auth = null;
});

describe("unauthorized access", () => {
  it("every admin API route refuses requests without a session", async () => {
    const routes = files("app/api/admin", /route\.ts$/);
    expect(routes.length).toBeGreaterThan(5);
    let checked = 0;
    for (const file of routes) {
      const exports = await load(file);
      const path = `/${relative(join(root, "app"), file)
        .replace(/\\/g, "/")
        .replace(/\/route\.ts$/, "")
        .replace(/\[id\]/, "abc123")}`;
      for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"]) {
        const handler = exports[method];
        if (typeof handler !== "function") continue;
        const response = (await (handler as (request: Request) => Promise<Response>)(
          request(method, path),
        )) as Response;
        expect(response.status, `${method} ${path}`).toBe(401);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(5);
  });

  it("every admin Server Action refuses callers without a session", async () => {
    const modules = files("lib/actions", /[\\/]admin[^\\/]*\.ts$/);
    let checked = 0;
    for (const file of modules) {
      const exports = await load(file);
      for (const [name, action] of Object.entries(exports)) {
        if (typeof action !== "function" || PUBLIC_ADMIN_ACTIONS.has(name)) continue;
        const result = (await (action as (input: unknown) => Promise<unknown>)({})) as {
          ok: boolean;
          code: string;
        };
        expect(result, `${relative(root, file)} → ${name}`).toMatchObject({
          ok: false,
          code: "UNAUTHORIZED",
        });
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(30);
  });

  it("staff can't use owner/admin-only actions or personal-data exports", async () => {
    await signIn("STAFF");
    const { refundOrderAction, cancelOrderAction } = await import("@/lib/actions/admin-orders");
    const { sendTestEmailAction } = await import("@/lib/actions/admin-notifications");
    const { unsubscribeSubscriberAction } = await import("@/lib/actions/admin-subscribers");
    const { saveSettingsAction } = await import("@/lib/actions/admin-settings");
    for (const [name, call] of [
      ["refund", () => refundOrderAction({ orderId: "abc", amount: 100 })],
      ["cancel", () => cancelOrderAction({ orderId: "abc", reason: "Testing access" })],
      ["test email", () => sendTestEmailAction({ to: "a@example.com" })],
      ["unsubscribe", () => unsubscribeSubscriberAction({ id: "abc" })],
      ["settings", () => saveSettingsAction({ key: "store", value: {} })],
    ] as const) {
      expect(await call(), name).toMatchObject({ ok: false, code: "FORBIDDEN" });
    }
    const exportRoute = await import("@/app/api/admin/subscribers/export/route");
    expect((await exportRoute.GET(request("GET", "/api/admin/subscribers/export"))).status).toBe(
      403,
    );
  });

  it("refuses cross-site POSTs to admin API routes even with a session", async () => {
    await signIn("OWNER");
    const preview = await import("@/app/api/admin/preview/route");
    if (typeof (preview as Record<string, unknown>).POST !== "function") return;
    const response = await (preview as unknown as { POST: (r: Request) => Promise<Response> }).POST(
      new Request("http://localhost:3000/api/admin/preview", {
        method: "POST",
        headers: { origin: "https://evil.example", host: "localhost:3000" },
        body: "{}",
      }),
    );
    expect(response.status).toBe(403);
  });
});
