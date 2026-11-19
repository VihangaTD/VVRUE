/**
 * Address form metadata for countries that need a state/province. Codes are
 * what's stored on the order and matched by tax rules (e.g. "NY").
 */
export type RegionOption = { code: string; name: string };

const US_STATES: RegionOption[] = [
  ["AL", "Alabama"],
  ["AK", "Alaska"],
  ["AZ", "Arizona"],
  ["AR", "Arkansas"],
  ["CA", "California"],
  ["CO", "Colorado"],
  ["CT", "Connecticut"],
  ["DE", "Delaware"],
  ["DC", "District of Columbia"],
  ["FL", "Florida"],
  ["GA", "Georgia"],
  ["HI", "Hawaii"],
  ["ID", "Idaho"],
  ["IL", "Illinois"],
  ["IN", "Indiana"],
  ["IA", "Iowa"],
  ["KS", "Kansas"],
  ["KY", "Kentucky"],
  ["LA", "Louisiana"],
  ["ME", "Maine"],
  ["MD", "Maryland"],
  ["MA", "Massachusetts"],
  ["MI", "Michigan"],
  ["MN", "Minnesota"],
  ["MS", "Mississippi"],
  ["MO", "Missouri"],
  ["MT", "Montana"],
  ["NE", "Nebraska"],
  ["NV", "Nevada"],
  ["NH", "New Hampshire"],
  ["NJ", "New Jersey"],
  ["NM", "New Mexico"],
  ["NY", "New York"],
  ["NC", "North Carolina"],
  ["ND", "North Dakota"],
  ["OH", "Ohio"],
  ["OK", "Oklahoma"],
  ["OR", "Oregon"],
  ["PA", "Pennsylvania"],
  ["RI", "Rhode Island"],
  ["SC", "South Carolina"],
  ["SD", "South Dakota"],
  ["TN", "Tennessee"],
  ["TX", "Texas"],
  ["UT", "Utah"],
  ["VT", "Vermont"],
  ["VA", "Virginia"],
  ["WA", "Washington"],
  ["WV", "West Virginia"],
  ["WI", "Wisconsin"],
  ["WY", "Wyoming"],
].map(([code, name]) => ({ code: code as string, name: name as string }));

const CA_PROVINCES: RegionOption[] = [
  ["AB", "Alberta"],
  ["BC", "British Columbia"],
  ["MB", "Manitoba"],
  ["NB", "New Brunswick"],
  ["NL", "Newfoundland and Labrador"],
  ["NS", "Nova Scotia"],
  ["NT", "Northwest Territories"],
  ["NU", "Nunavut"],
  ["ON", "Ontario"],
  ["PE", "Prince Edward Island"],
  ["QC", "Quebec"],
  ["SK", "Saskatchewan"],
  ["YT", "Yukon"],
].map(([code, name]) => ({ code: code as string, name: name as string }));

const AU_STATES: RegionOption[] = [
  ["ACT", "Australian Capital Territory"],
  ["NSW", "New South Wales"],
  ["NT", "Northern Territory"],
  ["QLD", "Queensland"],
  ["SA", "South Australia"],
  ["TAS", "Tasmania"],
  ["VIC", "Victoria"],
  ["WA", "Western Australia"],
].map(([code, name]) => ({ code: code as string, name: name as string }));

export type AddressFormat = {
  regionLabel: string;
  postalLabel: string;
  /** When set the region is a required select; otherwise an optional free-text field. */
  regions: RegionOption[] | null;
};

const FORMATS: Record<string, AddressFormat> = {
  US: { regionLabel: "State", postalLabel: "ZIP code", regions: US_STATES },
  CA: { regionLabel: "Province", postalLabel: "Postal code", regions: CA_PROVINCES },
  AU: { regionLabel: "State/territory", postalLabel: "Postcode", regions: AU_STATES },
  GB: { regionLabel: "County (optional)", postalLabel: "Postcode", regions: null },
};

const FALLBACK: AddressFormat = {
  regionLabel: "Region (optional)",
  postalLabel: "Postal code",
  regions: null,
};

export function addressFormatFor(country: string): AddressFormat {
  return FORMATS[country.toUpperCase()] ?? FALLBACK;
}
