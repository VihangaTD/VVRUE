/**
 * Shipping carriers staff can pick when creating a shipment, with the
 * public tracking page each one uses. Browser-safe (used by the shipment
 * form to prefill the tracking link and by the server to validate it).
 */

export type Carrier = {
  code: string;
  name: string;
  /** `{tracking}` is replaced with the URL-encoded tracking number. */
  trackingUrlTemplate: string | null;
};

export const CARRIERS = [
  {
    code: "usps",
    name: "USPS",
    trackingUrlTemplate: "https://tools.usps.com/go/TrackConfirmAction?tLabels={tracking}",
  },
  {
    code: "ups",
    name: "UPS",
    trackingUrlTemplate: "https://www.ups.com/track?tracknum={tracking}",
  },
  {
    code: "fedex",
    name: "FedEx",
    trackingUrlTemplate: "https://www.fedex.com/fedextrack/?trknbr={tracking}",
  },
  {
    code: "dhl",
    name: "DHL Express",
    trackingUrlTemplate:
      "https://www.dhl.com/global-en/home/tracking/tracking-express.html?tracking-id={tracking}",
  },
  {
    code: "royal-mail",
    name: "Royal Mail",
    trackingUrlTemplate: "https://www.royalmail.com/track-your-item#/tracking-results/{tracking}",
  },
  {
    code: "canada-post",
    name: "Canada Post",
    trackingUrlTemplate:
      "https://www.canadapost-postescanada.ca/track-reperage/en#/search?searchFor={tracking}",
  },
  {
    code: "australia-post",
    name: "Australia Post",
    trackingUrlTemplate: "https://auspost.com.au/mypost/track/details/{tracking}",
  },
  { code: "other", name: "Other carrier", trackingUrlTemplate: null },
] as const satisfies readonly Carrier[];

export type CarrierCode = (typeof CARRIERS)[number]["code"];

export const CARRIER_CODES = CARRIERS.map((carrier) => carrier.code) as [
  CarrierCode,
  ...CarrierCode[],
];

export function findCarrier(code: string): Carrier | null {
  return CARRIERS.find((carrier) => carrier.code === code) ?? null;
}

/** The carrier's tracking page for a number, or null when the carrier has none. */
export function trackingUrlFor(code: string, trackingNumber: string): string | null {
  const template = findCarrier(code)?.trackingUrlTemplate;
  const number = trackingNumber.trim();
  if (!template || !number) return null;
  return template.replace("{tracking}", encodeURIComponent(number));
}

/** Tracking links must be plain https URLs (they are emailed to customers). */
export function isSafeTrackingUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" && !url.username && !url.password && url.hostname.includes(".")
    );
  } catch {
    return false;
  }
}
