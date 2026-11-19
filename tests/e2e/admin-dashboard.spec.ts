import { expect, test } from "@playwright/test";

import { pngFile, signInAsAdmin } from "./admin-helpers";

// Admin pages are fully dynamic (per-request auth); allow for slow machines.
test.describe.configure({ timeout: 60_000 });

const SECTIONS = [
  "Dashboard",
  "Orders",
  "Products",
  "Collections",
  "Inventory",
  "Discounts",
  "Reviews",
  "Content",
  "Media Library",
  "Customers",
  "Subscribers",
  "Analytics",
  "Settings",
  "Audit Logs",
];

test.describe("admin shell", () => {
  test("desktop: collapsible sidebar with every section, remembered across reloads", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "Desktop sidebar");
    await signInAsAdmin(page);
    const nav = page.locator('[data-slot="sidebar"]');
    for (const name of SECTIONS) {
      await expect(nav.getByRole("link", { name: new RegExp(`^${name}`) })).toBeVisible();
    }
    await expect(page.getByRole("link", { name: /^Dashboard/ }).first()).toHaveAttribute(
      "aria-current",
      "page",
    );

    const wrapper = page.locator('[data-slot="sidebar"][data-state]').first();
    await expect(wrapper).toHaveAttribute("data-state", "expanded");
    await page.getByRole("button", { name: "Toggle navigation" }).click();
    await expect(wrapper).toHaveAttribute("data-state", "collapsed");
    await page.reload();
    await expect(page.locator('[data-slot="sidebar"][data-state]').first()).toHaveAttribute(
      "data-state",
      "collapsed",
    );
    await page.getByRole("button", { name: "Toggle navigation" }).click();
    await expect(page.locator('[data-slot="sidebar"][data-state]').first()).toHaveAttribute(
      "data-state",
      "expanded",
    );
  });

  test("mobile: navigation drawer and no sideways overflow", async ({ page, isMobile }) => {
    test.skip(!isMobile, "Mobile drawer");
    await signInAsAdmin(page);
    await page.getByRole("button", { name: "Toggle navigation" }).click();
    const drawer = page.getByRole("dialog");
    await expect(drawer.getByRole("link", { name: /^Media Library/ })).toBeVisible();
    await drawer.getByRole("link", { name: /^Audit Logs/ }).click();
    await expect(page).toHaveURL(/\/admin\/audit-logs$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    for (const path of [
      "/admin/dashboard",
      "/admin/media",
      "/admin/products",
      "/admin/audit-logs",
    ]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow, path).toBeLessThanOrEqual(0);
    }
  });

  test("command palette, account menu, and honest placeholders", async ({ page, isMobile }) => {
    await signInAsAdmin(page);
    const palette = page.getByRole("dialog", { name: "Search admin" });
    // Retry until hydration has attached the shortcut / click handler.
    await expect(async () => {
      if (isMobile) await page.getByRole("button", { name: "Search admin" }).click();
      else await page.keyboard.press("Control+k");
      await expect(palette).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 15_000 });
    await palette.getByRole("combobox").fill("audit");
    await palette.getByRole("option", { name: /Audit Logs/ }).click();
    await expect(page).toHaveURL(/\/admin\/audit-logs$/);
    await expect(
      page.getByText("auth.login", { exact: true }).filter({ visible: true }).first(),
    ).toBeVisible();

    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Account & security" }).click();
    await expect(page.getByText("This device")).toBeVisible();

    await page.goto("/admin/customers");
    await expect(page.getByRole("heading", { name: "Not built yet" })).toBeVisible();
    await expect(page.getByText("$", { exact: false })).toHaveCount(0);
  });
});

test.describe("dashboard", () => {
  test("shows real KPIs and switches periods", async ({ page }) => {
    await signInAsAdmin(page);
    const figures = page.getByRole("region", { name: "Key figures" });
    for (const label of [
      "Paid revenue",
      "Orders",
      "Average order value",
      "Units sold",
      "Low-stock variants",
      "Pending fulfilment",
    ]) {
      await expect(figures.getByText(label, { exact: true })).toBeVisible();
    }
    await expect(page.getByRole("heading", { name: "Recent orders" })).toBeVisible();
    await page.getByRole("link", { name: "7d" }).click();
    await expect(page).toHaveURL(/period=7d/);
    await expect(page.getByRole("link", { name: "7d" })).toHaveAttribute("aria-current", "page");
    await expect(
      page.locator(".recharts-surface").or(page.getByText("No paid orders in this period")).first(),
    ).toBeVisible();
    await page.getByRole("link", { name: "12m" }).click();
    await expect(page).toHaveURL(/period=12m/);
  });
});

test.describe("media library", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(({ isMobile }) => isMobile, "Upload flow runs once (desktop)");

  test("uploads directly with progress, verifies, edits, archives, and deletes", async ({
    page,
  }) => {
    // The longest admin journey (upload → verify → edit → archive → restore → delete ×2).
    test.slow();
    const folder = `e2e-${Date.now()}`;
    await signInAsAdmin(page, "/admin/media");
    // Retry the toggle until hydration has attached its handler.
    await expect(async () => {
      if (!(await page.getByLabel("Upload to folder").isVisible())) {
        await page.getByRole("button", { name: "Upload", exact: true }).click();
      }
      await expect(page.getByLabel("Upload to folder")).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 20_000 });
    await page.getByLabel("Upload to folder").selectOption("__new");
    await page.getByLabel("Folder name").fill(folder);
    await page
      .getByLabel("Choose files to upload")
      .setInputFiles([
        pngFile("e2e-front.png", 1),
        pngFile("e2e-back.png", 2),
        { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("not an image") },
      ]);
    const queue = page.getByRole("list", { name: "Upload queue" });
    await expect(queue.getByText("Unsupported file type", { exact: false })).toBeVisible();
    await expect(queue.getByText("Added")).toHaveCount(2, { timeout: 20_000 });

    await page.goto(`/admin/media?folder=${folder}`);
    const grid = page.getByRole("list", { name: "Media files" });
    await expect(grid.getByRole("listitem")).toHaveCount(2);

    await grid.getByRole("button", { name: /e2e-front\.png/ }).click();
    const panel = page.getByRole("dialog");
    await expect(panel.getByText("Not used anywhere. Safe to delete.")).toBeVisible();
    await panel.getByLabel("Alt text").fill("E2E front shot");
    await panel.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Saved")).toBeVisible();

    await panel.getByRole("button", { name: "Archive" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Archive" }).click();
    await expect(page.getByText("Archived", { exact: true }).first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(grid.getByRole("listitem")).toHaveCount(1);

    await page.goto(`/admin/media?status=ARCHIVED&folder=${folder}`);
    await page.getByRole("button", { name: /E2E front shot/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Restore" }).click();
    await expect(page.getByText("Restored")).toBeVisible();
    // The panel flips back to "Archive" once the restore is saved.
    await expect(page.getByRole("dialog").getByRole("button", { name: "Archive" })).toBeVisible();

    // Clean up: delete both uploads (removes them from the mock Cloudinary too).
    for (const name of [/E2E front shot/, /e2e-back\.png/]) {
      // Under heavy parallel load the list can briefly lag the last change; reload until it shows.
      await expect(async () => {
        await page.goto(`/admin/media?folder=${folder}`);
        await page
          .getByRole("list", { name: "Media files" })
          .getByRole("button", { name })
          .click({ timeout: 5_000 });
      }).toPass({ timeout: 30_000 });
      const details = page.getByRole("dialog");
      await expect(details.getByText("Not used anywhere. Safe to delete.")).toBeVisible();
      await details.getByRole("button", { name: "Delete" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
      await expect(page.getByText("Deleted", { exact: true })).toBeVisible();
    }
    await page.goto(`/admin/media?folder=${folder}`);
    await expect(page.getByText("No matches")).toBeVisible();
  });

  test("reorders a product gallery and picks from the library", async ({ page }) => {
    await signInAsAdmin(page, "/admin/products?q=archive-box-tee");
    await page
      .getByRole("link", { name: "Archive Box Tee", exact: true })
      .filter({ visible: true })
      .click();
    await expect(page).toHaveURL(/\/admin\/products\/[^/]+\/edit$/);
    const gallery = page.getByRole("list", { name: "Image order" });
    const altOf = (index: number) =>
      gallery.getByRole("listitem").nth(index).getByLabel("Alt text");
    const first = await altOf(0).inputValue();
    const second = await altOf(1).inputValue();
    const saved = page.getByRole("status").filter({ hasText: "All changes saved" });

    await page.getByRole("button", { name: "Move image 1 down" }).click();
    await expect(altOf(0)).toHaveValue(second);
    await page.getByRole("button", { name: "Save product" }).click();
    await expect(saved).toBeVisible();
    await page.reload();
    await expect(altOf(0)).toHaveValue(second);

    // Restore the original order so the demo storefront is unchanged.
    await page.getByRole("button", { name: "Move image 1 down" }).click();
    await page.getByRole("button", { name: "Save product" }).click();
    await expect(saved).toBeVisible();
    await page.reload();
    await expect(altOf(0)).toHaveValue(first);

    // Picker: choose an existing file, see it added, then discard.
    const count = await gallery.getByRole("listitem").count();
    await page.getByRole("button", { name: "Add images" }).click();
    const picker = page.getByRole("dialog", { name: "Add from media library" });
    const choice = picker
      .getByRole("list", { name: "Library files" })
      .getByRole("button", { name: /^Select / })
      .and(page.locator(":enabled"))
      .first();
    await choice.click();
    await picker.getByRole("button", { name: /^Add 1 file$/ }).click();
    await expect(gallery.getByRole("listitem")).toHaveCount(count + 1);
    await expect(page.getByText("Unsaved changes")).toBeVisible();
    await page.getByRole("button", { name: "Discard" }).click();
    await expect(gallery.getByRole("listitem")).toHaveCount(count);
  });
});
