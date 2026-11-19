import { describe, expect, it } from "vitest";

import { pluralize, slugify, truncate } from "@/lib/format/text";

describe("text helpers", () => {
  it("slugifies product names", () => {
    expect(slugify("Washed Box Tee — Black")).toBe("washed-box-tee-black");
    expect(slugify("  Café Hoodie (Faded)  ")).toBe("cafe-hoodie-faded");
    expect(slugify("---")).toBe("");
  });

  it("pluralizes counts", () => {
    expect(pluralize(1, "item")).toBe("1 item");
    expect(pluralize(3, "item")).toBe("3 items");
    expect(pluralize(2, "hoodie", "hoodies")).toBe("2 hoodies");
  });

  it("truncates at word boundaries", () => {
    expect(truncate("short", 10)).toBe("short");
    expect(truncate("Heavyweight garment washed oversized tee", 20)).toBe("Heavyweight garment…");
  });
});
