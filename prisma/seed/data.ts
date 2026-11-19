/**
 * DEMONSTRATION CONTENT ONLY.
 * Fictional VVRUE products, copy, discounts, and customers used to exercise the
 * store locally. Every SKU starts with "DEMO-", every product is tagged
 * "demo", and every image is labelled "DEMO". Replace before launch.
 */
import type { FitType, ProductStatus } from "../../lib/generated/prisma/enums";
import { BRAND } from "../../lib/brand";

export type DemoColor = { name: string; hex: string; slug: string };

export const COLORS = {
  washedBlack: { name: "Washed Black", hex: "#2B2A28", slug: "washed-black" },
  bone: { name: "Bone", hex: "#E6DCC8", slug: "bone" },
  fadedOlive: { name: "Faded Olive", hex: "#777B63", slug: "faded-olive" },
  rust: { name: "Burnt Rust", hex: "#A44C32", slug: "burnt-rust" },
  ash: { name: "Ash Grey", hex: "#8F8C85", slug: "ash-grey" },
  sand: { name: "Dune Sand", hex: "#C8B694", slug: "dune-sand" },
  navy: { name: "Faded Navy", hex: "#3E4757", slug: "faded-navy" },
  taupe: { name: "Dusty Taupe", hex: "#B6AA98", slug: "dusty-taupe" },
} satisfies Record<string, DemoColor>;

export const SIZES = ["XS", "S", "M", "L", "XL", "XXL"] as const;
export type Size = (typeof SIZES)[number];

export type GarmentKind = "tee" | "hoodie" | "zip-hoodie";

export type DemoProduct = {
  slug: string;
  name: string;
  category: "t-shirts" | "hoodies";
  garment: GarmentKind;
  status: ProductStatus;
  shortDescription: string;
  description: string;
  basePrice: number;
  compareAtPrice?: number;
  fit: FitType;
  material: string;
  fabricWeightGsm: number;
  careInstructions: string;
  washFinish: string;
  tags: string[];
  colors: DemoColor[];
  sizeGuide: "oversized-tee" | "regular-tee" | "hoodie";
  collections: string[];
  flags?: { featured?: boolean; newArrival?: boolean; bestSeller?: boolean };
  /** Text printed on the back-view illustration. */
  backPrint: string;
  /** Per-size price overrides (minor units). */
  sizePrices?: Partial<Record<Size, number>>;
  /** Stock per size for every colour, before per-colour tweaks. */
  stock: Record<Size, number>;
  /** Override stock for specific colour/size combos: "colour-slug:SIZE". */
  stockOverrides?: Record<string, number>;
};

const CARE_TEE =
  "Machine wash cold, inside out, with like colours. Tumble dry low or hang dry. Do not bleach. Warm iron on reverse. Expect gradual, even fading.";
const CARE_HOODIE =
  "Machine wash cold, inside out. Hang dry to keep the fleece lofty. Do not bleach or dry clean. Some colour transfer is possible for the first washes.";

export const DEMO_PRODUCTS: DemoProduct[] = [
  {
    slug: "archive-box-tee",
    name: "Archive Box Tee",
    category: "t-shirts",
    garment: "tee",
    status: "PUBLISHED",
    shortDescription:
      "The heavyweight everyday tee: boxy, dropped-shoulder, and softened like a ten-year-old favourite.",
    description:
      "Demonstration product. Cut from dense 260 gsm organic cotton jersey with a wide body, dropped shoulders, and a thick 1x1 ribbed collar that holds its shape. Each piece is garment dyed after sewing, then silicone softened so it feels broken-in from the first wear.",
    basePrice: 4800,
    fit: "OVERSIZED",
    material: "100% organic cotton jersey",
    fabricWeightGsm: 260,
    careInstructions: CARE_TEE,
    washFinish: "Garment dyed, silicone softened",
    tags: ["demo", "tee", "oversized", "heavyweight", "essentials"],
    colors: [COLORS.washedBlack, COLORS.bone],
    sizeGuide: "oversized-tee",
    collections: ["essentials", "archive-drop-01"],
    flags: { featured: true, bestSeller: true },
    backPrint: BRAND.name,
    stock: { XS: 8, S: 16, M: 24, L: 22, XL: 14, XXL: 6 },
  },
  {
    slug: "faded-logo-heavyweight-tee",
    name: "Faded Logo Heavyweight Tee",
    category: "t-shirts",
    garment: "tee",
    status: "PUBLISHED",
    shortDescription: "A cracked, sun-faded chest logo on our heaviest 280 gsm jersey.",
    description:
      "Demonstration product. Our heaviest tee, with a water-based logo print that is deliberately cracked and stone washed so it reads like a thrift-store find. Oversized through the body with a slightly cropped length.",
    basePrice: 5200,
    compareAtPrice: 6500,
    fit: "OVERSIZED",
    material: "100% cotton heavyweight jersey",
    fabricWeightGsm: 280,
    careInstructions: CARE_TEE,
    washFinish: "Stone washed with cracked water-based print",
    tags: ["demo", "tee", "oversized", "graphic", "sale"],
    colors: [COLORS.fadedOlive, COLORS.ash],
    sizeGuide: "oversized-tee",
    collections: ["washed-series"],
    flags: { newArrival: true },
    backPrint: "FADED",
    stock: { XS: 4, S: 10, M: 18, L: 18, XL: 9, XXL: 3 },
    stockOverrides: { "ash-grey:XS": 0, "faded-olive:XXL": 0 },
  },
  {
    slug: "underground-pigment-tee",
    name: "Underground Pigment Tee",
    category: "t-shirts",
    garment: "tee",
    status: "PUBLISHED",
    shortDescription: "Pigment-dyed boxy tee with a chalky, uneven tone that deepens at the seams.",
    description:
      "Demonstration product. Pigment dyeing leaves colour sitting on the surface of the fibre, so seams, collar, and hems fade first and every piece ends up slightly different. Boxy fit, standard length.",
    basePrice: 4500,
    fit: "BOXY",
    material: "100% combed cotton",
    fabricWeightGsm: 240,
    careInstructions: CARE_TEE,
    washFinish: "Pigment dyed, enzyme washed",
    tags: ["demo", "tee", "boxy", "pigment-dyed"],
    colors: [COLORS.rust, COLORS.washedBlack],
    sizeGuide: "oversized-tee",
    collections: ["washed-series"],
    backPrint: "UNDERGROUND",
    stock: { XS: 6, S: 12, M: 20, L: 16, XL: 10, XXL: 4 },
  },
  {
    slug: "tour-96-graphic-tee",
    name: "Tour '96 Graphic Tee",
    category: "t-shirts",
    garment: "tee",
    status: "PUBLISHED",
    shortDescription: "A fictional 1996 tour back print on a vintage-washed oversized body.",
    description:
      "Demonstration product. Inspired by bootleg band merch: a full back print listing dates for a tour that never happened, printed with plastisol inks and washed down for a soft hand-feel.",
    basePrice: 5500,
    compareAtPrice: 7000,
    fit: "OVERSIZED",
    material: "100% cotton jersey",
    fabricWeightGsm: 250,
    careInstructions: CARE_TEE,
    washFinish: "Vintage wash, softened plastisol print",
    tags: ["demo", "tee", "oversized", "graphic", "sale", "archive"],
    colors: [COLORS.bone, COLORS.sand],
    sizeGuide: "oversized-tee",
    collections: ["archive-drop-01"],
    flags: { featured: true },
    backPrint: "TOUR '96",
    stock: { XS: 3, S: 8, M: 12, L: 12, XL: 7, XXL: 2 },
  },
  {
    slug: "everyday-regular-tee",
    name: "Everyday Regular Tee",
    category: "t-shirts",
    garment: "tee",
    status: "PUBLISHED",
    shortDescription: "A cleaner, true-to-size cut for layering under hoodies and overshirts.",
    description:
      "Demonstration product. Mid-weight 200 gsm jersey in a regular fit with a tapered body and set-in sleeves. The extended XXL uses more fabric and is priced accordingly.",
    basePrice: 3800,
    fit: "REGULAR",
    material: "100% organic cotton",
    fabricWeightGsm: 200,
    careInstructions: CARE_TEE,
    washFinish: "Enzyme washed",
    tags: ["demo", "tee", "regular", "essentials", "layering"],
    colors: [COLORS.ash, COLORS.navy, COLORS.washedBlack],
    sizeGuide: "regular-tee",
    collections: ["essentials"],
    backPrint: BRAND.name,
    sizePrices: { XXL: 4200 },
    stock: { XS: 10, S: 20, M: 30, L: 28, XL: 16, XXL: 8 },
  },
  {
    slug: "washed-heavyweight-hoodie",
    name: "Washed Heavyweight Hoodie",
    category: "hoodies",
    garment: "hoodie",
    status: "PUBLISHED",
    shortDescription:
      "450 gsm brushed fleece, double-layer hood, and a wash that makes it feel years old.",
    description:
      "Demonstration product. Our signature hoodie: loopback outer with a brushed interior, a double-layer hood with flat cotton drawcords, and a kangaroo pocket bar-tacked at the stress points. Oversized with dropped shoulders.",
    basePrice: 9800,
    fit: "OVERSIZED",
    material: "80% cotton, 20% recycled polyester fleece",
    fabricWeightGsm: 450,
    careInstructions: CARE_HOODIE,
    washFinish: "Garment dyed, tumble washed",
    tags: ["demo", "hoodie", "oversized", "heavyweight", "essentials"],
    colors: [COLORS.washedBlack, COLORS.fadedOlive],
    sizeGuide: "hoodie",
    collections: ["essentials", "washed-series"],
    flags: { featured: true, bestSeller: true },
    backPrint: BRAND.name,
    stock: { XS: 5, S: 12, M: 18, L: 18, XL: 10, XXL: 4 },
  },
  {
    slug: "acid-wash-zip-hoodie",
    name: "Acid Wash Zip Hoodie",
    category: "hoodies",
    garment: "zip-hoodie",
    status: "PUBLISHED",
    shortDescription: "Full-zip hoodie with a mottled acid wash — no two are alike.",
    description:
      "Demonstration product. A relaxed full-zip in 420 gsm fleece, hand-treated with a stone-and-bleach acid wash for a mottled, high-contrast surface. Heavy metal zip with a garage-style pull.",
    basePrice: 11000,
    compareAtPrice: 13500,
    fit: "RELAXED",
    material: "100% cotton fleece",
    fabricWeightGsm: 420,
    careInstructions: CARE_HOODIE,
    washFinish: "Acid washed, stone tumbled",
    tags: ["demo", "hoodie", "zip", "acid-wash", "sale"],
    colors: [COLORS.ash],
    sizeGuide: "hoodie",
    collections: ["washed-series"],
    backPrint: "ACID",
    stock: { XS: 1, S: 2, M: 4, L: 3, XL: 2, XXL: 0 },
  },
  {
    slug: "archive-pullover-hoodie",
    name: "Archive Pullover Hoodie",
    category: "hoodies",
    garment: "hoodie",
    status: "PUBLISHED",
    shortDescription: "Boxy, cropped pullover in our heaviest 480 gsm fleece.",
    description:
      "Demonstration product. A wide, cropped silhouette taken from a 90s archive sample: short body, long sleeves, oversized hood, and a wide rib hem that sits at the waist.",
    basePrice: 10500,
    fit: "CROPPED",
    material: "100% organic cotton fleece",
    fabricWeightGsm: 480,
    careInstructions: CARE_HOODIE,
    washFinish: "Sun-faded garment dye",
    tags: ["demo", "hoodie", "cropped", "heavyweight", "archive"],
    colors: [COLORS.sand, COLORS.rust],
    sizeGuide: "hoodie",
    collections: ["archive-drop-01"],
    flags: { newArrival: true },
    backPrint: "ARCHIVE",
    stock: { XS: 4, S: 9, M: 14, L: 12, XL: 8, XXL: 3 },
  },
  {
    slug: "night-shift-thermal-tee",
    name: "Night Shift Thermal Tee",
    category: "t-shirts",
    garment: "tee",
    status: "DRAFT",
    shortDescription: "Waffle-knit thermal tee — in development.",
    description: "Demonstration product (draft). Not visible on the storefront until published.",
    basePrice: 4600,
    fit: "REGULAR",
    material: "100% cotton waffle knit",
    fabricWeightGsm: 220,
    careInstructions: CARE_TEE,
    washFinish: "Enzyme washed",
    tags: ["demo", "tee", "thermal"],
    colors: [COLORS.taupe],
    sizeGuide: "regular-tee",
    collections: [],
    backPrint: "NIGHT SHIFT",
    stock: { XS: 0, S: 6, M: 10, L: 10, XL: 6, XXL: 0 },
  },
  {
    slug: "prototype-001-hoodie",
    name: "Prototype 001 Hoodie",
    category: "hoodies",
    garment: "hoodie",
    status: "ARCHIVED",
    shortDescription: "First-run sample hoodie, retired.",
    description:
      "Demonstration product (archived). Kept for order history; hidden from the storefront.",
    basePrice: 9000,
    fit: "OVERSIZED",
    material: "100% cotton fleece",
    fabricWeightGsm: 400,
    careInstructions: CARE_HOODIE,
    washFinish: "Raw, unwashed",
    tags: ["demo", "hoodie", "archived"],
    colors: [COLORS.navy],
    sizeGuide: "hoodie",
    collections: [],
    backPrint: "001",
    stock: { XS: 0, S: 1, M: 2, L: 1, XL: 0, XXL: 0 },
  },
];

export const DEMO_COLLECTIONS = [
  {
    slug: "archive-drop-01",
    name: "Archive Drop 01",
    description:
      "Demonstration collection. Silhouettes and prints pulled from an imagined 90s archive.",
    isFeatured: true,
    position: 0,
  },
  {
    slug: "washed-series",
    name: "The Washed Series",
    description:
      "Demonstration collection. Pigment, acid, and stone washes, with finishes that change as you wear them.",
    isFeatured: true,
    position: 1,
  },
  {
    slug: "essentials",
    name: "Essentials",
    description: "Demonstration collection. Heavyweight staples in core colours.",
    isFeatured: false,
    position: 2,
  },
] as const;

/** Rasterised editorial artwork used by homepage sections and category tiles. */
export const EDITORIAL_IMAGES = {
  heroDesktop: { key: "demo/editorial/hero-desktop.jpg", width: 2400, height: 1350 },
  heroMobile: { key: "demo/editorial/hero-mobile.jpg", width: 1080, height: 1440 },
  categoryTees: { key: "demo/editorial/category-tees.jpg", width: 1200, height: 1500 },
  categoryHoodies: { key: "demo/editorial/category-hoodies.jpg", width: 1200, height: 1500 },
  story: { key: "demo/editorial/story-washed-series.jpg", width: 2000, height: 1250 },
  philosophy: { key: "demo/editorial/philosophy-fabric.jpg", width: 1400, height: 1750 },
} as const;

export function demoImageKey(productSlug: string, view: string, color?: DemoColor) {
  return `demo/products/${productSlug}${color ? `-${color.slug}` : ""}-${view}.svg`;
}

export function demoCollectionImageKey(collectionSlug: string) {
  return `demo/collections/${collectionSlug}.svg`;
}
