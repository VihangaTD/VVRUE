import { getCurrencyExponent } from "@/lib/format/currency";

/** Minor units → PayPal's decimal string ("1234" USD → "12.34"). */
export function toProviderDecimal(minor: number, currency: string): string {
  const exponent = getCurrencyExponent(currency);
  if (!Number.isSafeInteger(minor)) throw new RangeError(`Invalid amount ${minor}`);
  const negative = minor < 0;
  const digits = String(Math.abs(minor)).padStart(exponent + 1, "0");
  const whole = exponent ? digits.slice(0, -exponent) : digits;
  const fraction = exponent ? `.${digits.slice(-exponent)}` : "";
  return `${negative ? "-" : ""}${whole}${fraction}`;
}

/** PayPal's decimal string → minor units. Rejects anything that isn't a plain amount. */
export function fromProviderDecimal(value: string, currency: string): number {
  const exponent = getCurrencyExponent(currency);
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!match) throw new RangeError(`Invalid amount "${value}"`);
  const [, sign, whole = "0", fraction = ""] = match;
  if (fraction.length > exponent) throw new RangeError(`Too many decimals in "${value}"`);
  const minor = Number(whole + fraction.padEnd(exponent, "0"));
  return sign ? -minor : minor;
}
