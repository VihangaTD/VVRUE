import { ImageResponse } from "next/og";

import { BRAND, BRAND_LOGOS } from "@/lib/brand";
import { brandImageDataUri } from "@/lib/brand-assets";

const size = { width: 1200, height: 630 };

/**
 * Default social card, used when Settings → SEO has no sharing image.
 * (A route rather than `opengraph-image.tsx` so a chosen image can replace it.)
 * Shows the official light VVRUE logo when it's installed (lib/brand.ts),
 * otherwise the brand name typeset in heavy capitals.
 */
export async function GET() {
  const logo = await brandImageDataUri(BRAND_LOGOS.primaryOnDark);
  const logoHeight = 96;
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: 72,
        background: "#181817",
        color: "#EDE5D6",
      }}
    >
      {logo && BRAND_LOGOS.primaryOnDark ? (
        // eslint-disable-next-line @next/next/no-img-element -- rendered to PNG by ImageResponse
        <img
          src={logo}
          alt={BRAND.name}
          height={logoHeight}
          width={Math.round(
            (BRAND_LOGOS.primaryOnDark.width / BRAND_LOGOS.primaryOnDark.height) * logoHeight,
          )}
        />
      ) : (
        <div style={{ fontSize: 88, fontWeight: 800, letterSpacing: 2, lineHeight: 1 }}>
          {BRAND.name}
        </div>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ fontSize: 96, fontWeight: 800, lineHeight: 0.95, letterSpacing: -2 }}>
          {BRAND.tagline.toUpperCase()}
        </div>
        <div style={{ fontSize: 28, color: "#B6AA98", letterSpacing: 4 }}>
          VINTAGE STREETWEAR · OVERSIZED TEES & HOODIES
        </div>
      </div>
      <div style={{ display: "flex", height: 12, width: 160, background: "#A44C32" }} />
    </div>,
    { ...size, headers: { "Cache-Control": "public, max-age=86400, immutable" } },
  );
}
