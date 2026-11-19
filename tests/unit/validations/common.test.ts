import { describe, expect, it } from "vitest";
import { z } from "zod";

import { actionValidationError } from "@/lib/action-result";
import {
  emailSchema,
  idSchema,
  moneyAmountSchema,
  paginationSchema,
  searchQuerySchema,
  slugSchema,
} from "@/lib/validations/common";

describe("common schemas", () => {
  it("normalizes emails", () => {
    expect(emailSchema.parse("  Hello@VV.Store ")).toBe("hello@vv.store");
    expect(emailSchema.safeParse("nope").success).toBe(false);
  });

  it("validates slugs and ids", () => {
    expect(slugSchema.safeParse("washed-box-tee").success).toBe(true);
    expect(slugSchema.safeParse("Washed Box").success).toBe(false);
    expect(idSchema.safeParse("clx1abc2def3").success).toBe(true);
    expect(idSchema.safeParse("1; DROP TABLE").success).toBe(false);
  });

  it("only accepts integer minor-unit money", () => {
    expect(moneyAmountSchema.safeParse(4500).success).toBe(true);
    expect(moneyAmountSchema.safeParse(45.5).success).toBe(false);
    expect(moneyAmountSchema.safeParse(-1).success).toBe(false);
  });

  it("coerces and bounds pagination from search params", () => {
    expect(paginationSchema.parse({ page: "2", pageSize: "12" })).toEqual({
      page: 2,
      pageSize: 12,
    });
    expect(paginationSchema.parse({})).toEqual({ page: 1, pageSize: 24 });
    expect(paginationSchema.safeParse({ pageSize: "500" }).success).toBe(false);
  });

  it("collapses whitespace in search queries", () => {
    expect(searchQuerySchema.parse("  washed   hoodie ")).toBe("washed hoodie");
  });
});

describe("actionValidationError", () => {
  it("maps zod issues to field errors", () => {
    const schema = z.object({ email: emailSchema, slug: slugSchema });
    const parsed = schema.safeParse({ email: "bad", slug: "Bad Slug" });
    expect(parsed.success).toBe(false);
    if (parsed.success) return;

    const result = actionValidationError(parsed.error);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(Object.keys(result.fieldErrors ?? {})).toEqual(["email", "slug"]);
  });
});
