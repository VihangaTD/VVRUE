import { expect, type Page } from "@playwright/test";

import { E2E_ADMIN } from "./admin-credentials";

/** Signs in through the real login form and lands on the requested admin page. */
export async function signInAsAdmin(page: Page, path = "/admin/dashboard") {
  await page.goto(path);
  await expect(page).toHaveURL(/\/admin\/login/);
  await page.getByLabel("Email").fill(E2E_ADMIN.email);
  await page.getByLabel("Password", { exact: true }).fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(new RegExp(`${path.replace(/[?]/g, "\\?")}$`));
}

/** A tiny valid PNG (1×1), with a varying byte so each upload is unique. */
export function pngFile(name: string, seed = 0) {
  const base = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  const buffer = Buffer.concat([base, Buffer.from([seed % 256])]);
  return { name, mimeType: "image/png", buffer };
}
