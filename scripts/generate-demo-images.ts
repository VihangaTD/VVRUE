/**
 * Generates original SVG illustrations for the DEMO catalog into
 * public/demo/. Every image carries a visible "DEMO" label.
 *
 *   pnpm demo:images
 *
 * Output is committed so seeding works offline; re-run after editing
 * prisma/seed/data.ts. Real product photography replaces these via Cloudinary.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import sharp from "sharp";

import { BRAND } from "../lib/brand";

import {
  DEMO_COLLECTIONS,
  DEMO_PRODUCTS,
  EDITORIAL_IMAGES,
  demoCollectionImageKey,
  demoImageKey,
  type DemoProduct,
  type GarmentKind,
} from "../prisma/seed/data";

const INK = "#181817";
const CREAM = "#EDE5D6";
const TAUPE = "#B6AA98";
const RUST = "#A44C32";

function shade(hex: string, amount: number): string {
  const value = Number.parseInt(hex.slice(1), 16);
  const channel = (shift: number) => {
    const c = (value >> shift) & 0xff;
    const mixed = amount < 0 ? c * (1 + amount) : c + (255 - c) * amount;
    return Math.round(Math.min(255, Math.max(0, mixed)))
      .toString(16)
      .padStart(2, "0");
  };
  return `#${channel(16)}${channel(8)}${channel(0)}`;
}

function isLight(hex: string): boolean {
  const value = Number.parseInt(hex.slice(1), 16);
  const r = (value >> 16) & 0xff;
  const g = (value >> 8) & 0xff;
  const b = value & 0xff;
  return 0.299 * r + 0.587 * g + 0.114 * b > 150;
}

const escapeXml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/'/g, "&apos;");

const grainFilter = (id: string, opacity: number) => `
  <filter id="${id}" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="3" stitchTiles="stitch"/>
    <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 ${opacity} 0"/>
    <feComposite in2="SourceGraphic" operator="in"/>
  </filter>`;

/** Visible "DEMO" label. Top-right by default so storefront badges (top-left) never cover it. */
const demoTag = (
  fill: string,
  text: string,
  width = 800,
  top = 32,
  align: "center" | "right" = "right",
) => {
  // Centred for portrait crops, which object-cover trims heavily on both sides.
  const x = align === "right" ? width - 222 : width / 2 - 95;
  return `
  <g font-family="ui-monospace, Menlo, monospace" font-size="18" letter-spacing="3">
    <rect x="${x}" y="${top}" width="190" height="40" fill="${fill}"/>
    <text x="${x + 16}" y="${top + 26}" fill="${text}">DEMO · ${BRAND.name}</text>
  </g>`;
};

const caption = (label: string, color: string, y = 960) =>
  `<text x="400" y="${y}" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="18" letter-spacing="6" fill="${color}">${escapeXml(label)}</text>`;

// Detail strokes/fills use inline attributes (not <style> classes) so several
// garments in one SVG can't override each other's colours.
function garmentPaths(kind: GarmentKind, view: "front" | "back", dark: string) {
  const rib = `stroke="${dark}"`;
  const ribFill = `fill="${dark}"`;
  if (kind === "tee") {
    const neck = view === "front" ? "C 330 215, 470 215, 510 170" : "C 340 188, 460 188, 510 170";
    return {
      body: `M 290 170 ${neck} L 640 215 L 735 400 L 640 445 L 600 395 L 600 860 L 200 860 L 200 395 L 160 445 L 65 400 L 160 215 Z`,
      details: [
        `<path d="M 290 170 ${neck}" fill="none" stroke-width="14" ${rib}/>`,
        `<rect x="200" y="842" width="400" height="18" ${ribFill}/>`,
      ],
      printY: view === "back" ? 420 : 330,
    };
  }
  const zip = kind === "zip-hoodie" && view === "front";
  const hoodFront =
    view === "front"
      ? `<path d="M 318 238 C 318 150, 482 150, 482 238 C 452 268, 348 268, 318 238 Z" ${ribFill}/>`
      : "";
  return {
    body: `M 270 240 C 260 120, 330 70, 400 70 C 470 70, 540 120, 530 240 L 660 290 L 730 760 L 640 780 L 595 470 L 595 880 L 205 880 L 205 470 L 160 780 L 70 760 L 140 290 Z`,
    details: [
      hoodFront,
      `<rect x="205" y="846" width="390" height="34" ${ribFill}/>`,
      `<path d="M 70 760 L 160 780 L 166 745 L 76 726 Z" ${ribFill}/>`,
      `<path d="M 730 760 L 640 780 L 634 745 L 724 726 Z" ${ribFill}/>`,
      ...(view === "front" && !zip
        ? [
            `<path d="M 290 680 L 510 680 L 545 800 L 255 800 Z" fill="none" stroke-width="5" ${rib}/>`,
          ]
        : []),
      ...(view === "front"
        ? [
            `<path d="M 372 262 L 366 400" stroke-width="5" ${rib} fill="none"/>`,
            `<path d="M 428 262 L 434 400" stroke-width="5" ${rib} fill="none"/>`,
          ]
        : []),
      ...(zip
        ? [
            `<path d="M 400 262 L 400 880" stroke-width="6" stroke-dasharray="4 4" ${rib} fill="none"/>`,
          ]
        : []),
    ],
    printY: view === "back" ? 470 : 420,
  };
}

function garment(product: DemoProduct, colorHex: string, view: "front" | "back", transform = "") {
  const dark = shade(colorHex, -0.28);
  const { body, details, printY } = garmentPaths(product.garment, view, dark);
  const ink = isLight(colorHex) ? INK : CREAM;
  const printText = view === "back" ? product.backPrint : BRAND.name;
  const fontSize = view === "back" ? (printText.length > 8 ? 52 : 92) : 26;
  const acid = product.washFinish.toLowerCase().includes("acid");

  return `
  <g transform="${transform}">
    <path d="${body}" fill="${colorHex}" stroke="${dark}" stroke-width="3"/>
    ${acid ? `<path d="${body}" fill="${CREAM}" opacity="0.35" filter="url(#mottle)"/>` : ""}
    ${details.join("\n    ")}
    <text x="${view === "back" ? 400 : 470}" y="${printY}" text-anchor="middle" font-family="Impact, 'Arial Narrow', sans-serif" font-size="${fontSize}" fill="${ink}" opacity="0.82" letter-spacing="2">${escapeXml(printText)}</text>
    <path d="${body}" fill="#000" opacity="0.18" filter="url(#grain)"/>
  </g>`;
}

const svg = (width: number, height: number, content: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
  <defs>${grainFilter("grain", 0.9)}
    <filter id="mottle"><feTurbulence type="fractalNoise" baseFrequency="0.018" numOctaves="2" seed="7"/><feColorMatrix type="luminanceToAlpha"/><feComponentTransfer><feFuncA type="discrete" tableValues="0 0 1 1"/></feComponentTransfer><feComposite in2="SourceGraphic" operator="in"/></filter>
    <filter id="bg-grain">${grainFilter("inner", 0.12).replace(/<\/?filter[^>]*>/g, "")}</filter>
  </defs>
${content}
</svg>
`;

function productView(
  product: DemoProduct,
  colorHex: string,
  colorName: string,
  view: "front" | "back",
) {
  return svg(
    800,
    1000,
    `<rect width="800" height="1000" fill="${CREAM}"/>
  <rect width="800" height="1000" fill="${INK}" opacity="0.08" filter="url(#bg-grain)"/>
  ${demoTag(INK, CREAM, 800, 32, "center")}
  ${garment(product, colorHex, view, "translate(0 20)")}
  ${caption(`${view.toUpperCase()} — ${colorName.toUpperCase()}`, shade(INK, 0.35))}`,
  );
}

function detailView(product: DemoProduct, colorHex: string) {
  const dark = shade(colorHex, -0.3);
  const text = isLight(colorHex) ? INK : CREAM;
  return svg(
    800,
    1000,
    `<rect width="800" height="1000" fill="${colorHex}"/>
  <rect width="800" height="1000" fill="#000" opacity="0.35" filter="url(#grain)"/>
  <path d="M 0 640 C 200 610, 600 670, 800 630" stroke="${dark}" stroke-width="5" stroke-dasharray="14 10" fill="none"/>
  <path d="M 0 668 C 200 638, 600 698, 800 658" stroke="${dark}" stroke-width="5" stroke-dasharray="14 10" fill="none"/>
  <g transform="rotate(-4 400 420)">
    <rect x="290" y="330" width="220" height="150" fill="${CREAM}" stroke="${INK}" stroke-width="3"/>
    <text x="400" y="410" text-anchor="middle" font-family="Impact, 'Arial Narrow', sans-serif" font-size="58" fill="${INK}">${BRAND.name}</text>
    <text x="400" y="455" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="16" letter-spacing="4" fill="${RUST}">${product.fabricWeightGsm} GSM</text>
  </g>
  ${demoTag(INK, CREAM, 800, 32, "center")}
  ${caption(`DETAIL — ${product.washFinish.toUpperCase()}`, text, 930)}`,
  );
}

function lifestyleView(product: DemoProduct, colorHex: string) {
  return svg(
    800,
    1000,
    `<rect width="800" height="1000" fill="${INK}"/>
  <rect width="800" height="1000" fill="${TAUPE}" opacity="0.2" filter="url(#bg-grain)"/>
  <text x="400" y="560" text-anchor="middle" font-family="Impact, 'Arial Narrow', sans-serif" font-size="300" fill="none" stroke="${shade(INK, 0.18)}" stroke-width="4">${BRAND.name}</text>
  <ellipse cx="400" cy="900" rx="250" ry="26" fill="#000" opacity="0.45"/>
  ${garment(product, colorHex, "front", "translate(110 150) scale(0.72)")}
  ${demoTag(CREAM, INK, 800, 32, "center")}
  ${caption(`LOOKBOOK — ${product.name.toUpperCase()}`, TAUPE)}`,
  );
}

// The UI overlays the collection name, so the artwork carries no title text.
function collectionHero(products: DemoProduct[]) {
  const shown = products.slice(0, 3);
  const pieces = shown
    .map((product, index) =>
      garment(
        product,
        product.colors[0]?.hex ?? TAUPE,
        "front",
        `translate(${120 + index * 460} 180) scale(0.62)`,
      ),
    )
    .join("\n");
  return svg(
    1600,
    900,
    `<rect width="1600" height="900" fill="${INK}"/>
  <rect width="1600" height="900" fill="${TAUPE}" opacity="0.18" filter="url(#bg-grain)"/>
  ${pieces}
  ${demoTag(CREAM, INK, 1600)}`,
  );
}

function write(key: string, content: string) {
  const path = join(process.cwd(), "public", key);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf8");
}

// -----------------------------------------------------------------------------
// Editorial artwork. Rasterised to JPEG so phones don't render heavy SVG
// filters, and next/image can serve AVIF/WebP. Every piece carries "DEMO".
// -----------------------------------------------------------------------------

const product = (slug: string): DemoProduct => {
  const found = DEMO_PRODUCTS.find((item) => item.slug === slug);
  if (!found) throw new Error(`Unknown demo product ${slug}`);
  return found;
};
const colorOf = (slug: string, index = 0) => product(slug).colors[index]?.hex ?? TAUPE;

function atmosphere(w: number, h: number, base: string, glow: string, leak = RUST) {
  return `
  <defs>
    <radialGradient id="glow" cx="0.62" cy="0.38" r="0.75">
      <stop offset="0" stop-color="${glow}"/><stop offset="1" stop-color="${base}"/>
    </radialGradient>
    <radialGradient id="leak" cx="0.04" cy="0.02" r="0.55">
      <stop offset="0" stop-color="${leak}" stop-opacity="0.5"/><stop offset="1" stop-color="${leak}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="vignette" cx="0.5" cy="0.5" r="0.75">
      <stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.55"/>
    </radialGradient>
    <pattern id="dots" width="9" height="9" patternUnits="userSpaceOnUse">
      <circle cx="4.5" cy="4.5" r="1.1" fill="${CREAM}" opacity="0.06"/>
    </pattern>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#glow)"/>
  <rect width="${w}" height="${h}" fill="url(#leak)"/>`;
}

function finish(w: number, h: number, grain = 0.2) {
  return `
  <rect width="${w}" height="${h}" fill="url(#dots)"/>
  <rect width="${w}" height="${h}" fill="${CREAM}" opacity="${grain}" filter="url(#bg-grain)"/>
  <rect width="${w}" height="${h}" fill="url(#vignette)"/>`;
}

function floorShadow(cx: number, cy: number, rx: number) {
  return `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${rx * 0.09}" fill="#000" opacity="0.5"/>`;
}

/** A garment hanging from a rail on a wire hanger. */
function hanging(
  slug: string,
  colorIndex: number,
  x: number,
  railY: number,
  scale: number,
  tilt = 0,
) {
  const item = product(slug);
  const neckY = item.garment === "tee" ? 170 : 85;
  const hookY = railY + 26;
  const shoulderY = railY + 60;
  const transform = `translate(${x - 400 * scale} ${shoulderY - neckY * scale}) rotate(${tilt} ${400 * scale} ${neckY * scale}) scale(${scale})`;
  return `
  <path d="M ${x} ${railY} q 14 0 14 12 q 0 12 -14 14 L ${x - 120 * scale} ${shoulderY} L ${x + 120 * scale} ${shoulderY} L ${x} ${hookY}" fill="none" stroke="#8d8577" stroke-width="4"/>
  ${garment(item, colorOf(slug, colorIndex), "front", transform)}`;
}

function heroArt(w: number, h: number, portrait: boolean) {
  const hoodieSlug = "archive-pullover-hoodie";
  const teeSlug = "underground-pigment-tee";
  const hoodie = garment(
    product(hoodieSlug),
    colorOf(hoodieSlug),
    "front",
    portrait
      ? `translate(${w * 0.16} ${h * 0.1}) rotate(-5 400 500) scale(1.05)`
      : `translate(${w * 0.52} ${h * 0.02}) rotate(-6 400 500) scale(1.35)`,
  );
  const tee = garment(
    product(teeSlug),
    colorOf(teeSlug),
    "front",
    portrait
      ? `translate(${w * -0.12} ${h * 0.42}) rotate(9 400 500) scale(0.85)`
      : `translate(${w * 0.33} ${h * 0.3}) rotate(10 400 500) scale(0.95)`,
  );
  return svg(
    w,
    h,
    `${atmosphere(w, h, "#121211", "#3b3631")}
  <text x="${portrait ? w * 0.5 : w * 0.62}" y="${portrait ? h * 0.55 : h * 0.86}" text-anchor="middle" font-family="Impact, 'Arial Narrow', sans-serif" font-size="${portrait ? h * 0.3 : h * 0.55}" fill="none" stroke="#2c2926" stroke-width="5">${BRAND.name}</text>
  ${floorShadow(portrait ? w * 0.6 : w * 0.73, portrait ? h * 0.93 : h * 0.97, portrait ? w * 0.42 : w * 0.24)}
  ${tee}
  ${hoodie}
  ${finish(w, h, 0.18)}
  ${portrait ? demoTag(CREAM, INK, w, 110, "center") : demoTag(CREAM, INK, w, 110)}`,
  );
}

function categoryArt(w: number, h: number, kind: "tees" | "hoodies") {
  const railY = h * 0.14;
  const pieces =
    kind === "tees"
      ? [
          hanging("archive-box-tee", 1, w * 0.26, railY, 0.62, -2),
          hanging("underground-pigment-tee", 0, w * 0.5, railY + 6, 0.62, 1.5),
          hanging("faded-logo-heavyweight-tee", 0, w * 0.74, railY, 0.62, -1),
        ]
      : [
          hanging("washed-heavyweight-hoodie", 1, w * 0.3, railY, 0.6, -1.5),
          hanging("archive-pullover-hoodie", 0, w * 0.7, railY + 6, 0.6, 1.5),
        ];
  const [base, glow] = kind === "tees" ? ["#bfb4a2", "#e9e0cf"] : ["#2d2f26", "#5d6150"];
  return svg(
    w,
    h,
    `${atmosphere(w, h, base, glow, kind === "tees" ? RUST : "#c98a5c")}
  <rect x="0" y="${railY - 6}" width="${w}" height="10" fill="#6f685d"/>
  ${floorShadow(w * 0.5, h * 0.95, w * 0.42)}
  ${pieces.join("")}
  ${finish(w, h, kind === "tees" ? 0.12 : 0.2)}
  ${demoTag(INK, CREAM, w)}`,
  );
}

function storyArt(w: number, h: number) {
  const railY = h * 0.16;
  return svg(
    w,
    h,
    `${atmosphere(w, h, "#141413", "#45403a")}
  <rect x="${w * 0.08}" y="${railY - 6}" width="${w * 0.84}" height="10" fill="#4b4640"/>
  ${floorShadow(w * 0.5, h * 0.95, w * 0.4)}
  ${hanging("faded-logo-heavyweight-tee", 0, w * 0.2, railY, 0.6, -1.5)}
  ${hanging("acid-wash-zip-hoodie", 0, w * 0.4, railY, 0.6, 1)}
  ${hanging("underground-pigment-tee", 0, w * 0.6, railY, 0.6, -1)}
  ${hanging("washed-heavyweight-hoodie", 1, w * 0.8, railY, 0.6, 1.5)}
  ${finish(w, h, 0.2)}
  ${demoTag(CREAM, INK, w)}`,
  );
}

function philosophyArt(w: number, h: number) {
  const base = colorOf("archive-pullover-hoodie");
  const stitch = shade(base, -0.18);
  const rows: string[] = [];
  for (let row = 0; row * 18 < h; row += 1) {
    for (let col = 0; col * 14 < w; col += 1) {
      const x = col * 14 + (row % 2) * 7;
      rows.push(
        `<path d="M ${x} ${row * 18} l 7 14 l 7 -14" fill="none" stroke="${stitch}" stroke-width="2" opacity="0.55"/>`,
      );
    }
  }
  return svg(
    w,
    h,
    `<rect width="${w}" height="${h}" fill="${base}"/>
  ${rows.join("")}
  <defs>
    <linearGradient id="fold" x1="0" x2="1"><stop offset="0" stop-color="#000" stop-opacity="0.35"/><stop offset="0.5" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.25"/></linearGradient>
    <radialGradient id="vignette" cx="0.5" cy="0.5" r="0.75"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.5"/></radialGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#fold)"/>
  <path d="M 0 ${h * 0.7} C ${w * 0.3} ${h * 0.67}, ${w * 0.7} ${h * 0.73}, ${w} ${h * 0.69}" stroke="${shade(base, -0.45)}" stroke-width="7" stroke-dasharray="20 12" fill="none"/>
  <g transform="rotate(-5 ${w / 2} ${h * 0.42})">
    <rect x="${w * 0.3}" y="${h * 0.33}" width="${w * 0.4}" height="${h * 0.18}" fill="${CREAM}" stroke="${INK}" stroke-width="4"/>
    <text x="${w / 2}" y="${h * 0.435}" text-anchor="middle" font-family="Impact, 'Arial Narrow', sans-serif" font-size="${h * 0.062}" fill="${INK}">${BRAND.name}</text>
    <text x="${w / 2}" y="${h * 0.485}" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="${h * 0.017}" letter-spacing="6" fill="${RUST}">MADE TO FADE · 480 GSM</text>
  </g>
  <rect width="${w}" height="${h}" fill="#000" opacity="0.28" filter="url(#grain)"/>
  <rect width="${w}" height="${h}" fill="url(#vignette)"/>
  ${demoTag(INK, CREAM, w)}`,
  );
}

async function writeJpeg(key: string, content: string) {
  const path = join(process.cwd(), "public", key);
  mkdirSync(dirname(path), { recursive: true });
  await sharp(Buffer.from(content))
    .jpeg({ quality: 84, mozjpeg: true, progressive: true })
    .toFile(path);
}

async function main() {
  let count = 0;
  for (const item of DEMO_PRODUCTS) {
    for (const variantColor of item.colors) {
      for (const view of ["front", "back"] as const) {
        write(
          demoImageKey(item.slug, view, variantColor),
          productView(item, variantColor.hex, variantColor.name, view),
        );
        count += 1;
      }
    }
    const primary = item.colors[0];
    if (primary) {
      write(demoImageKey(item.slug, "detail"), detailView(item, primary.hex));
      write(demoImageKey(item.slug, "lifestyle"), lifestyleView(item, primary.hex));
      count += 2;
    }
  }
  for (const collection of DEMO_COLLECTIONS) {
    const products = DEMO_PRODUCTS.filter((item) => item.collections.includes(collection.slug));
    write(demoCollectionImageKey(collection.slug), collectionHero(products));
    count += 1;
  }

  const { heroDesktop, heroMobile, categoryTees, categoryHoodies, story, philosophy } =
    EDITORIAL_IMAGES;
  await writeJpeg(heroDesktop.key, heroArt(heroDesktop.width, heroDesktop.height, false));
  await writeJpeg(heroMobile.key, heroArt(heroMobile.width, heroMobile.height, true));
  await writeJpeg(categoryTees.key, categoryArt(categoryTees.width, categoryTees.height, "tees"));
  await writeJpeg(
    categoryHoodies.key,
    categoryArt(categoryHoodies.width, categoryHoodies.height, "hoodies"),
  );
  await writeJpeg(story.key, storyArt(story.width, story.height));
  await writeJpeg(philosophy.key, philosophyArt(philosophy.width, philosophy.height));
  count += 6;

  console.warn(`Generated ${count} demo images in public/demo/`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
