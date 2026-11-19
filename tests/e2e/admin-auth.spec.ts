import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { E2E_ADMIN, E2E_CLOUDINARY } from "./admin-credentials";

/** Production builds use the __Host- prefixed name (HTTPS-only, host-locked). */
const COOKIE = "__Host-vv_admin";

/** Submits the form and waits for the Server Action response before returning. */
async function signIn(
  page: Page,
  email: string = E2E_ADMIN.email,
  password: string = E2E_ADMIN.password,
) {
  const submit = page.getByRole("button", { name: "Sign in" });
  await expect(submit).toBeEnabled();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await Promise.all([
    page.waitForResponse(
      (response) =>
        response.request().method() === "POST" && response.url().includes("/admin/login"),
    ),
    submit.click(),
  ]);
}

async function signOut(page: Page) {
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
}

test.describe("admin route protection", () => {
  test.skip(({ isMobile }) => isMobile, "HTTP-level checks run once");

  test("redirects signed-out visitors to sign-in with a safe return path", async ({ request }) => {
    for (const path of [
      "/admin/dashboard",
      "/admin/products",
      "/admin/orders/123",
      "/admin/settings",
    ]) {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status(), path).toBe(307);
      expect(response.headers().location).toBe(`/admin/login?next=${encodeURIComponent(path)}`);
    }
    const root = await request.get("/admin", { maxRedirects: 0 });
    expect(root.headers().location).toBe("/admin/login");
  });

  test("the admin API refuses unauthenticated and forged requests", async ({ request }) => {
    expect((await request.get("/api/admin/session")).status()).toBe(401);
    expect((await request.delete("/api/admin/session")).status()).toBe(401);
    const forged = await request.get("/api/admin/session", {
      headers: { cookie: `${COOKIE}=forged.seal.value` },
    });
    expect(forged.status()).toBe(401);
  });

  test("the sign-in page is private, unframeable, and uncached", async ({ request }) => {
    const response = await request.get("/admin/login");
    expect(response.status()).toBe(200);
    const headers = response.headers();
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["cache-control"]).toContain("no-store");
    const html = await response.text();
    expect(html).toMatch(/<meta name="robots" content="noindex, nofollow"/);
    expect(html).not.toContain(E2E_ADMIN.passwordHash);
  });

  test("client bundles never contain the password hash or secrets", async () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.(js|html|json|txt)$/.test(name)) files.push(path);
      }
    };
    walk(join(process.cwd(), ".next", "static"));
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      expect(content.includes(E2E_ADMIN.passwordHash), file).toBe(false);
      expect(content.includes(E2E_ADMIN.authSecret), file).toBe(false);
      expect(content.includes(E2E_CLOUDINARY.apiSecret), file).toBe(false);
      // Any Argon2 PHC string with a salt and digest (the env schema's "$argon2id$"
      // prefix check is code, not a credential).
      expect(/\$argon2id\$v=\d+\$m=\d+,t=\d+,p=\d+\$[A-Za-z0-9+/]{16,}\$/.test(content), file).toBe(
        false,
      );
    }
  });
});

test.describe("admin sign-in", () => {
  // Several full sign-in round trips (Argon2 + dynamic pages) per test.
  test.describe.configure({ timeout: 60_000 });
  test("rejects wrong credentials with a generic message", async ({ page }) => {
    await page.goto("/admin/login");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await signIn(page, E2E_ADMIN.email, "definitely-not-the-password");
    await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toHaveText(
      "Incorrect email or password.",
    );
    await expect(page.getByLabel("Password", { exact: true })).toHaveValue("");
    await expect(page.getByLabel("Email")).toHaveValue(E2E_ADMIN.email);
    await expect(page).toHaveURL(/\/admin\/login/);
  });

  test("signs in, returns to the requested page, and signs out", async ({ page, context }) => {
    await page.goto("/admin/dashboard");
    await expect(page).toHaveURL(/\/admin\/login\?next=%2Fadmin%2Fdashboard$/);
    await signIn(page);

    await expect(page).toHaveURL(/\/admin\/dashboard$/);
    await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
    await page.goto("/admin/account");
    await expect(page.getByText(`Signed in as ${E2E_ADMIN.email}`).first()).toBeVisible();
    await expect(page.getByText("This device")).toBeVisible();

    const cookie = (await context.cookies()).find((item) => item.name === COOKIE);
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: "Strict", path: "/" });
    expect(cookie?.domain).toBe("localhost");
    expect(cookie?.value).not.toContain(E2E_ADMIN.email);

    const me = await page.request.get("/api/admin/session");
    expect(me.status()).toBe(200);
    expect(await me.json()).toMatchObject({ user: { email: E2E_ADMIN.email, role: "OWNER" } });

    // A signed-in admin visiting the login page goes straight to the dashboard.
    await page.goto("/admin/login");
    await expect(page).toHaveURL(/\/admin\/dashboard$/);

    await signOut(page);
    await expect(page).toHaveURL(/\/admin\/login\?signedOut=1$/);
    await expect(page.getByRole("status")).toHaveText("You've been signed out.");

    // The old cookie is dead even if replayed: the session was revoked server-side.
    if (cookie) await context.addCookies([cookie]);
    await page.goto("/admin/dashboard");
    await expect(page).toHaveURL(/\/admin\/login/);
    expect((await page.request.get("/api/admin/session")).status()).toBe(401);
  });

  test("ignores external return targets", async ({ page }) => {
    await page.goto("/admin/login?next=https%3A%2F%2Fevil.example%2Fsteal");
    await signIn(page);
    await expect(page).toHaveURL(/\/admin\/dashboard$/);
  });

  test("blocks repeated failures for an email without revealing whether it exists", async ({
    page,
  }) => {
    const email = `probe-${Date.now()}-${test.info().project.name}@vv.test`;
    await page.goto("/admin/login");
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await signIn(page, email, `wrong-password-${attempt}`);
      await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toHaveText(
        "Incorrect email or password.",
      );
    }
    await signIn(page, email, "wrong-password-final");
    await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toHaveText(
      /Too many sign-in attempts. Try again in \d+ minutes?\./,
    );
  });
});
