import { describe, expect, it } from "vitest";

import {
  formatDate,
  formatDateTime,
  formatLongDate,
  formatRelativeTime,
  toDate,
  toISODateString,
} from "@/lib/format/date";

const instant = "2026-10-31T23:30:00.000Z";

describe("date formatting", () => {
  it("formats in UTC by default for stable SSR output", () => {
    expect(formatDate(instant)).toBe("Oct 31, 2026");
    expect(formatLongDate(instant)).toBe("October 31, 2026");
    expect(formatDateTime(instant)).toMatch(/^Oct 31, 2026,? 11:30\sPM$/);
  });

  it("respects an explicit time zone", () => {
    expect(formatDate(instant, { timeZone: "Asia/Colombo" })).toBe("Nov 1, 2026");
  });

  it("accepts Date, string, and epoch inputs", () => {
    const date = new Date(instant);
    expect(toDate(date)).toBe(date);
    expect(toDate(date.getTime()).toISOString()).toBe(instant);
    expect(toISODateString(instant)).toBe(instant);
  });

  it("throws on invalid dates", () => {
    expect(() => toDate("not a date")).toThrow(RangeError);
  });
});

describe("formatRelativeTime", () => {
  const now = new Date("2026-10-31T12:00:00.000Z");

  it("picks the largest sensible unit", () => {
    expect(formatRelativeTime("2026-10-28T12:00:00.000Z", { now })).toBe("3 days ago");
    expect(formatRelativeTime("2026-10-31T14:00:00.000Z", { now })).toBe("in 2 hours");
    expect(formatRelativeTime("2026-10-30T12:00:00.000Z", { now })).toBe("yesterday");
    expect(formatRelativeTime(now, { now })).toBe("now");
  });
});
