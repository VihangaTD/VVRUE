/**
 * Date helpers built on Intl. A fixed time zone is passed explicitly so a date
 * rendered on the server matches the client and hydration stays stable.
 */

const DEFAULT_LOCALE = "en-US";
const DEFAULT_TIME_ZONE = "UTC";

export type DateInput = Date | string | number;

export type FormatDateOptions = {
  locale?: string;
  timeZone?: string;
};

export function toDate(input: DateInput): Date {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) {
    throw new RangeError(`Invalid date: ${String(input)}`);
  }
  return date;
}

/** "Oct 31, 2026" */
export function formatDate(
  input: DateInput,
  { locale = DEFAULT_LOCALE, timeZone = DEFAULT_TIME_ZONE }: FormatDateOptions = {},
): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone }).format(toDate(input));
}

/** "October 31, 2026" */
export function formatLongDate(
  input: DateInput,
  { locale = DEFAULT_LOCALE, timeZone = DEFAULT_TIME_ZONE }: FormatDateOptions = {},
): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone }).format(toDate(input));
}

/** "Oct 31, 2026, 2:05 PM" */
export function formatDateTime(
  input: DateInput,
  { locale = DEFAULT_LOCALE, timeZone = DEFAULT_TIME_ZONE }: FormatDateOptions = {},
): string {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  }).format(toDate(input));
}

const RELATIVE_UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ["year", 60 * 60 * 24 * 365],
  ["month", 60 * 60 * 24 * 30],
  ["week", 60 * 60 * 24 * 7],
  ["day", 60 * 60 * 24],
  ["hour", 60 * 60],
  ["minute", 60],
  ["second", 1],
];

/**
 * "3 days ago", "in 2 hours". Pass `now` explicitly when rendering on the
 * server so the output is deterministic.
 */
export function formatRelativeTime(
  input: DateInput,
  { locale = DEFAULT_LOCALE, now = new Date() }: { locale?: string; now?: DateInput } = {},
): string {
  const diffSeconds = Math.round((toDate(input).getTime() - toDate(now).getTime()) / 1000);
  const formatter = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });

  for (const [unit, secondsInUnit] of RELATIVE_UNITS) {
    if (Math.abs(diffSeconds) >= secondsInUnit || unit === "second") {
      return formatter.format(Math.round(diffSeconds / secondsInUnit), unit);
    }
  }
  return formatter.format(0, "second");
}

/** Machine-readable value for <time dateTime>. */
export function toISODateString(input: DateInput): string {
  return toDate(input).toISOString();
}
