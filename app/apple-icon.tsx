import { ImageResponse } from "next/og";

import { BRAND_LOGOS } from "@/lib/brand";
import { brandImageDataUri } from "@/lib/brand-assets";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/**
 * iOS home-screen icon: the official /brand/apple-touch-icon.png when it's
 * installed (lib/brand.ts), otherwise a neutral placeholder "V" on washed black.
 */
export default async function AppleIcon() {
  const official = await brandImageDataUri(BRAND_LOGOS.appleTouchIcon);
  return new ImageResponse(
    official ? (
      // eslint-disable-next-line @next/next/no-img-element -- rendered to PNG by ImageResponse
      <img src={official} alt="" width={180} height={180} />
    ) : (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#181817",
        }}
      >
        <svg width="72" height="88" viewBox="5 16 26 32" fill="#EDE5D6">
          <path d="M5 16h7l6 22 6-22h7l-9.5 32h-7z" />
        </svg>
      </div>
    ),
    size,
  );
}
