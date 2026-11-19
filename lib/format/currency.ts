/**
 * Money helpers. All monetary values are stored and computed as integers in
 * the currency's minor unit (e.g. cents) to avoid floating point drift.
 * Prices are always resolved on the server; these helpers only convert and
 * display them.
 */

const DEFAULT_LOCALE = "en-US";

export type Money = {
  /** Integer amount in minor units (cents for USD). */
  amount: number;
  /** ISO 4217 currency code. */
  currency: string;
};

/** Number of decimal places a currency uses (USD = 2, JPY = 0, KWD = 3). */
export function getCurrencyExponent(currency: string): number {
  const { maximumFractionDigits } = new Intl.NumberFormat(DEFAULT_LOCALE, {
    style: "currency",
    currency,
  }).resolvedOptions();
  return maximumFractionDigits ?? 2;
}

/** Converts a major-unit decimal (19.99) to integer minor units (1999). */
export function toMinorUnits(majorAmount: number, currency: string): number {
  if (!Number.isFinite(majorAmount)) {
    throw new RangeError(`Invalid amount: ${majorAmount}`);
  }
  const factor = 10 ** getCurrencyExponent(currency);
  return Math.round(majorAmount * factor);
}

/** Converts integer minor units (1999) to a major-unit decimal (19.99). */
export function fromMinorUnits(minorAmount: number, currency: string): number {
  assertMinorUnits(minorAmount);
  return minorAmount / 10 ** getCurrencyExponent(currency);
}

export type FormatPriceOptions = {
  locale?: string;
  /** Hide ".00" on whole amounts (e.g. "$45" instead of "$45.00"). */
  compactWholeAmounts?: boolean;
  /** Use accounting-style display for negative amounts like discounts. */
  signDisplay?: Intl.NumberFormatOptions["signDisplay"];
};

/** Formats integer minor units as a localized currency string. */
export function formatPrice(
  minorAmount: number,
  currency: string,
  { locale = DEFAULT_LOCALE, compactWholeAmounts = false, signDisplay }: FormatPriceOptions = {},
): string {
  const major = fromMinorUnits(minorAmount, currency);
  const isWhole = Number.isInteger(major);
  const exponent = getCurrencyExponent(currency);

  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    signDisplay,
    minimumFractionDigits: compactWholeAmounts && isWhole ? 0 : exponent,
    maximumFractionDigits: exponent,
  }).format(major);
}

export function formatMoney(money: Money, options?: FormatPriceOptions): string {
  return formatPrice(money.amount, money.currency, options);
}

/** Formats a price range, collapsing to a single price when min === max. */
export function formatPriceRange(
  minAmount: number,
  maxAmount: number,
  currency: string,
  options?: FormatPriceOptions,
): string {
  if (minAmount === maxAmount) return formatPrice(minAmount, currency, options);
  return `${formatPrice(minAmount, currency, options)} – ${formatPrice(maxAmount, currency, options)}`;
}

/** Percentage saved between a compare-at price and the current price. */
export function getDiscountPercent(compareAtAmount: number, amount: number): number {
  assertMinorUnits(compareAtAmount);
  assertMinorUnits(amount);
  if (compareAtAmount <= 0 || amount >= compareAtAmount) return 0;
  return Math.round(((compareAtAmount - amount) / compareAtAmount) * 100);
}

function assertMinorUnits(value: number): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`Money amounts must be integer minor units, received ${value}`);
  }
}
