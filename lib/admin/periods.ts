/** Reporting periods for the dashboard. Buckets are UTC days or months. */
export const PERIODS = {
  "7d": { label: "7 days", bucket: "day", days: 7 },
  "30d": { label: "30 days", bucket: "day", days: 30 },
  "90d": { label: "90 days", bucket: "day", days: 90 },
  "12m": { label: "12 months", bucket: "month", months: 12 },
} as const;

export type PeriodKey = keyof typeof PERIODS;
export type Bucket = "day" | "month";

export function isPeriodKey(value: unknown): value is PeriodKey {
  return typeof value === "string" && Object.hasOwn(PERIODS, value);
}

const DAY = 86_400_000;

/** [start, end) for the period ending now, plus the equally long period before it. */
export function periodRange(key: PeriodKey, now = new Date()) {
  const period = PERIODS[key];
  const end = now;
  let start: Date;
  let previousStart: Date;
  if ("months" in period) {
    start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (period.months - 1), 1));
    previousStart = new Date(
      Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - period.months, 1),
    );
  } else {
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    start = new Date(today - (period.days - 1) * DAY);
    previousStart = new Date(start.getTime() - period.days * DAY);
  }
  // The previous window covers the same elapsed span, so partial periods compare fairly.
  const previousEnd = new Date(previousStart.getTime() + (end.getTime() - start.getTime()));
  return { start, end, previousStart, previousEnd, bucket: period.bucket as Bucket };
}

export type SeriesPoint = { bucket: string; revenue: number; orders: number };

function bucketKey(date: Date, bucket: Bucket) {
  const iso = date.toISOString();
  return bucket === "month" ? `${iso.slice(0, 7)}-01` : iso.slice(0, 10);
}

/** One point per bucket between start and end, with real zeros where nothing sold. */
export function fillSeries(
  rows: ReadonlyArray<{ bucket: Date; revenue: number; orders: number }>,
  { start, end, bucket }: { start: Date; end: Date; bucket: Bucket },
): SeriesPoint[] {
  const byKey = new Map(rows.map((row) => [bucketKey(row.bucket, bucket), row]));
  const points: SeriesPoint[] = [];
  const cursor = new Date(start);
  while (cursor < end) {
    const key = bucketKey(cursor, bucket);
    const row = byKey.get(key);
    points.push({ bucket: key, revenue: row?.revenue ?? 0, orders: row?.orders ?? 0 });
    if (bucket === "month") cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    else cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return points;
}

/** Percentage change, or null when there's no baseline to compare with. */
export function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}
