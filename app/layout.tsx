import type { Metadata, Viewport } from "next";
import { Anton, Archivo, Instrument_Serif, JetBrains_Mono } from "next/font/google";

import { BRAND_LOGOS } from "@/lib/brand";
import { MotionProvider } from "@/components/animations/motion-provider";
import { RouteScrollReset } from "@/components/shared/route-scroll-reset";
import { Toaster } from "@/components/ui/sonner";
import { siteConfig } from "@/lib/site-config";
import { getSiteIdentity } from "@/lib/storefront/identity";
import { cn } from "@/lib/utils";

import "./globals.css";

const archivo = Archivo({
  subsets: ["latin"],
  variable: "--font-archivo",
  display: "swap",
});

const anton = Anton({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-anton",
  display: "swap",
});

const instrumentSerif = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  variable: "--font-instrument-serif",
  display: "swap",
  preload: false,
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
  preload: false,
});

/** Site-wide defaults from Settings (name, SEO, favicon, sharing image). Pages override them. */
export async function generateMetadata(): Promise<Metadata> {
  const identity = await getSiteIdentity();
  const { seo } = identity;
  // Settings → SEO image, else the official VVRUE share image, else the generated card.
  const ogImages = identity.ogImage
    ? [identity.ogImage]
    : BRAND_LOGOS.socialImage
      ? [{ ...BRAND_LOGOS.socialImage, url: BRAND_LOGOS.socialImage.src, alt: identity.name }]
      : [{ url: "/api/og", width: 1200, height: 630 }];
  return {
    metadataBase: new URL(siteConfig.url),
    title: { default: seo.defaultTitle, template: seo.titleTemplate },
    description: seo.defaultDescription,
    applicationName: identity.name,
    keywords: seo.keywords.length ? seo.keywords : [...siteConfig.keywords],
    authors: [{ name: identity.legalName }],
    creator: identity.legalName,
    formatDetection: { telephone: false, address: false, email: false },
    icons: {
      // Settings → Store favicon, else the official VVRUE favicon, else the placeholder.
      icon: identity.favicon
        ? [{ url: identity.favicon.url, type: identity.favicon.type }]
        : [{ url: BRAND_LOGOS.favicon?.src ?? "/icon.svg", type: "image/svg+xml" }],
    },
    openGraph: {
      type: "website",
      siteName: identity.name,
      locale: siteConfig.locale.replace("-", "_"),
      url: "/",
      title: seo.defaultTitle,
      description: seo.defaultDescription,
      images: ogImages,
    },
    twitter: {
      card: "summary_large_image",
      title: seo.defaultTitle,
      description: seo.defaultDescription,
      images: ogImages.map((image) => image.url),
    },
    robots: { index: true, follow: true },
  };
}

export const viewport: Viewport = {
  themeColor: siteConfig.themeColor.light,
  colorScheme: "light",
  // Lets the layout extend under notches; components pad with env(safe-area-inset-*).
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      // Next.js 16 no longer pauses `scroll-smooth` during navigation; this
      // opts back in, so route changes jump instead of gliding.
      data-scroll-behavior="smooth"
      className={cn(
        archivo.variable,
        anton.variable,
        instrumentSerif.variable,
        jetbrainsMono.variable,
        "h-full",
      )}
    >
      <body className="flex min-h-full flex-col">
        <MotionProvider>{children}</MotionProvider>
        <RouteScrollReset />
        {/* Lifted above the sticky save/publish bars so toasts never cover their buttons. */}
        <Toaster position="bottom-right" offset={{ bottom: 88 }} mobileOffset={{ bottom: 88 }} />
      </body>
    </html>
  );
}
