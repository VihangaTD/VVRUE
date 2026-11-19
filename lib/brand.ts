/**
 * VVRUE brand configuration: the single source of the brand name, its
 * default copy, and the official logo files. Import from here instead of
 * writing the name out. Store owners can still override the name, copy, logo,
 * and favicon in Admin → Settings; these are the defaults and fallbacks.
 *
 * Safe for client and server code: no secrets, no environment access.
 */
export const BRAND = {
  name: "VVRUE",
  shortName: "VVRUE",
  /** Default legal name for footers and emails (editable in Settings → Store). */
  legalName: "VVRUE Studio",
  tagline: "Worn in. Built to outlast.",
  description:
    "VVRUE is a vintage streetwear label making heavyweight oversized tees and hoodies with washed textures, 90s attitude, and timeless cuts.",
  /**
   * Display prefix of order numbers ("VV-001042"). Kept from before the
   * rebrand on purpose: it's the reference customers already have in their
   * emails and support searches by. Parsing accepts "VV-" and "VVRUE-", so
   * switching this to "VVRUE" later is a one-line change that breaks nothing.
   */
  orderPrefix: "VV",
  /** Prefix for SKUs generated for new products. Existing SKUs never change. */
  skuPrefix: "VV",
  /** Prefix for discount codes generated in the admin. Existing codes never change. */
  discountCodePrefix: "VVRUE",
} as const;

export type BrandImage = {
  /** Path under /public, e.g. "/brand/vvrue-logo.svg". */
  src: string;
  /** Intrinsic size of the artwork, used to keep its aspect ratio. */
  width: number;
  height: number;
};

/**
 * Official VVRUE logo files, served from /public/brand. Each entry stays
 * `null` until the original artwork is added there; meanwhile the interface
 * shows the brand name typeset in the display face (components/shared/logo.tsx)
 * and generated placeholder icons. Never substitute a redrawn logo here.
 *
 * To install: copy the files into public/brand/ with these names and fill in
 * each entry's real width/height (from the file, so nothing is stretched).
 */
export const BRAND_LOGOS: {
  /** Primary horizontal logo, dark artwork for light backgrounds: /brand/vvrue-logo.svg */
  primary: BrandImage | null;
  /** Primary logo, light artwork for dark backgrounds: /brand/vvrue-logo-light.svg */
  primaryOnDark: BrandImage | null;
  /** Compact symbol, dark: /brand/vvrue-mark.svg */
  mark: BrandImage | null;
  /** Compact symbol, light: /brand/vvrue-mark-light.svg */
  markOnDark: BrandImage | null;
  /** Browser favicon (square SVG): /brand/favicon.svg */
  favicon: BrandImage | null;
  /** iOS home-screen icon, 180×180 PNG: /brand/apple-touch-icon.png */
  appleTouchIcon: BrandImage | null;
  /** PWA icons, 192×192 and 512×512 PNG: /brand/icon-192.png, /brand/icon-512.png */
  icon192: BrandImage | null;
  icon512: BrandImage | null;
  /** Default social sharing image, 1200×630 PNG/JPG: /brand/og-image.png */
  socialImage: BrandImage | null;
  /**
   * Email header logo, dark artwork as a PNG (most email apps don't show SVG),
   * about 2× its display size, e.g. 480 px wide: /brand/vvrue-logo-email.png
   */
  email: BrandImage | null;
} = {
  primary: null,
  primaryOnDark: null,
  mark: null,
  markOnDark: null,
  favicon: null,
  appleTouchIcon: null,
  icon192: null,
  icon512: null,
  socialImage: null,
  email: null,
};

/** "Page title | VVRUE"-style helpers keep the separator consistent. */
export const brandTitle = (title: string) => `${title} | ${BRAND.name}`;
