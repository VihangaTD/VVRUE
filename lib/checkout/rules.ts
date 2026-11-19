/**
 * Destination rules for checkout, configured in SiteSetting (shipping, tax).
 * Pure functions: the quote engine applies them on the server.
 */
import type { SettingValue } from "@/lib/validations/settings";

export type Destination = { country: string; region?: string | null };
type ShippingMethod = SettingValue<"shipping">["methods"][number];

const normalizeRegion = (region: string | null | undefined) =>
  region?.trim().toUpperCase().replace(/\s+/g, " ") || null;

/** Methods offered for a destination (all methods when no destination is known yet). */
export function shippingMethodsFor(
  methods: readonly ShippingMethod[],
  destination: Destination | null | undefined,
): ShippingMethod[] {
  if (!destination) return [...methods];
  const country = destination.country.toUpperCase();
  return methods.filter((method) => !method.countries || method.countries.includes(country));
}

/**
 * Tax rate (basis points) for a destination: a country + region rule wins,
 * then a country-wide rule, then the default rate. 0 when tax is disabled.
 */
export function taxRateFor(
  tax: SettingValue<"tax">,
  destination: Destination | null | undefined,
): number {
  if (!tax.enabled) return 0;
  if (!destination) return tax.rateBps;
  const country = destination.country.toUpperCase();
  const region = normalizeRegion(destination.region);
  const regional = region
    ? tax.rates.find((rule) => rule.country === country && normalizeRegion(rule.region) === region)
    : undefined;
  const national = tax.rates.find((rule) => rule.country === country && !rule.region);
  return (regional ?? national)?.rateBps ?? tax.rateBps;
}

export function isShippableCountry(shipping: SettingValue<"shipping">, country: string) {
  const code = country.toUpperCase();
  return (
    shipping.allowedCountries.includes(code) &&
    shippingMethodsFor(shipping.methods, { country: code }).length > 0
  );
}
