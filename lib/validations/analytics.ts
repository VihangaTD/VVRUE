/**
 * Analytics date ranges (UTC days, inclusive), shared by the page and the
 * CSV export so both report exactly the same window.
 */

export const ANALYTICS_PRESETS = {
  "7d": { label: "Last 7 days", days: 7 },
  "30d": { label: "Last 30 days", days: 30 },
  "90d": { label: "Last 90 days", days: 90 },
  "12m": { label: "Last 12 months", days: 365 },
  ytd: { label: "Year to date", days: null },
} as const;

export type AnalyticsPreset = keyof typeof ANALYTICS_PRESETS;

export const ANALYTICS_REPORTS = [
  "summary",
  "revenue",
  "products",
  "collections",
  "discounts",
  "payments",
  "refunds",
  "low-stock",
] as const;

export type AnalyticsReport = (typeof ANALYTICS_REPORTS)[number];

export type AnalyticsRange = {
  /** Inclusive first day (UTC midnight). */
  start: Date;
  /** Exclusive end (UTC midnight after the last day). */
  end: Date;
  from: string;
  to: string;
  bucket: "day" | "month";
  preset: AnalyticsPreset | null;
};

const DAY = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Longest range one report covers (keeps queries and charts bounded). */
export const MAX_RANGE_DAYS = 3 * 366;

const isoDay = (date: Date) => date.toISOString().slice(0, 10);

function parseDay(value: string | null | undefined) {
  if (!value || !DATE.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || isoDay(date) !== value ? null : date;
}

/** From URL params: a preset, or a custom from/to; defaults to the last 30 days. */
export function parseAnalyticsRange(
  params: URLSearchParams | Record<string, string | string[] | undefined>,
  now = new Date(),
): AnalyticsRange {
  const get = (key: string) => {
    const value = params instanceof URLSearchParams ? params.get(key) : params[key];
    return typeof value === "string" ? value : null;
  };
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const tomorrow = new Date(today.getTime() + DAY);

  let from = parseDay(get("from"));
  let to = parseDay(get("to"));
  let preset: AnalyticsPreset | null = null;
  if (!from || !to || from > to) {
    const requested = get("preset");
    preset =
      requested && Object.hasOwn(ANALYTICS_PRESETS, requested)
        ? (requested as AnalyticsPreset)
        : "30d";
    const days = ANALYTICS_PRESETS[preset].days;
    to = today;
    from =
      days === null
        ? new Date(Date.UTC(now.getUTCFullYear(), 0, 1))
        : new Date(today.getTime() - (days - 1) * DAY);
  }
  if (to > today) to = today;
  if ((to.getTime() - from.getTime()) / DAY > MAX_RANGE_DAYS) {
    from = new Date(to.getTime() - MAX_RANGE_DAYS * DAY);
  }
  const end = new Date(Math.min(to.getTime() + DAY, tomorrow.getTime()));
  const spanDays = Math.round((end.getTime() - from.getTime()) / DAY);
  return {
    start: from,
    end,
    from: isoDay(from),
    to: isoDay(to),
    bucket: spanDays > 92 ? "month" : "day",
    preset,
  };
}

export function isAnalyticsReport(value: unknown): value is AnalyticsReport {
  return typeof value === "string" && (ANALYTICS_REPORTS as readonly string[]).includes(value);
}
