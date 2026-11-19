// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Architecture guard: authorization must live in every admin entry point,
 * not just in Proxy or a layout. New admin Server Actions and Route Handlers
 * fail this test unless they go through `adminAction` / `adminRoute`.
 */
const root = process.cwd();

function filesUnder(dir: string, match: (path: string) => boolean): string[] {
  const out: string[] = [];
  const walk = (current: string) => {
    for (const name of readdirSync(current)) {
      const path = join(current, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (match(path)) out.push(path);
    }
  };
  walk(join(root, dir));
  return out;
}

/** Sign-in/out are the only admin actions that must run without a session. */
const PUBLIC_ADMIN_ACTIONS = new Set(["loginAction", "logoutAction"]);

describe("admin authorization coverage", () => {
  it("wraps every admin Server Action in adminAction", () => {
    const modules = filesUnder("lib/actions", (path) => /[\\/]admin[^\\/]*\.ts$/.test(path));
    expect(modules.length).toBeGreaterThan(0);
    for (const file of modules) {
      const source = readFileSync(file, "utf8");
      expect(source.startsWith('"use server"'), relative(root, file)).toBe(true);
      for (const [, name] of source.matchAll(/export\s+async\s+function\s+(\w+)/g)) {
        expect(
          PUBLIC_ADMIN_ACTIONS.has(name ?? ""),
          `${relative(root, file)}: ${name} must use adminAction`,
        ).toBe(true);
      }
      for (const [, name, init] of source.matchAll(/export\s+const\s+(\w+)\s*=\s*([\w.]+)/g)) {
        expect(init, `${relative(root, file)}: ${name}`).toBe("adminAction");
      }
    }
  });

  it("wraps every admin Route Handler in adminRoute", () => {
    const routes = filesUnder("app/api/admin", (path) => /route\.ts$/.test(path));
    expect(routes.length).toBeGreaterThan(0);
    for (const file of routes) {
      const source = readFileSync(file, "utf8");
      expect(source, relative(root, file)).not.toMatch(
        /export\s+(async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE)/,
      );
      for (const [, method, init] of source.matchAll(
        /export\s+const\s+(GET|POST|PUT|PATCH|DELETE)\s*=\s*(\w+)/g,
      )) {
        expect(init, `${relative(root, file)}: ${method}`).toBe("adminRoute");
      }
    }
  });

  it("authorizes inside every admin page, not only in the layout", () => {
    // Every admin page except the public sign-in (and the redirecting index).
    const pages = filesUnder(
      "app/(admin)/admin",
      (path) =>
        /page\.tsx$/.test(path) &&
        !/[\\/]login[\\/]/.test(path) &&
        !/admin[\\/]page\.tsx$/.test(path),
    );
    expect(pages.length).toBeGreaterThan(0);
    for (const file of pages) {
      expect(readFileSync(file, "utf8"), relative(root, file)).toMatch(
        /requireAdminPage\(|requireAdmin\(/,
      );
    }
  });
});
