import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { HomeSections } from "@/components/home/home-sections";
import { Container } from "@/components/shared/container";
import { Button } from "@/components/ui/button";
import { JsonLd } from "@/components/seo/json-ld";
import { BRAND_LOGOS } from "@/lib/brand";
import { siteConfig } from "@/lib/site-config";
import { getHomepage } from "@/lib/storefront/home";
import { getSiteIdentity } from "@/lib/storefront/identity";

/** Shown only when no homepage sections are configured yet (fresh install). */
function EmptyHomepage() {
  return (
    <section className="dark flex min-h-[70svh] items-end bg-background py-16">
      <Container className="space-y-6">
        <h1 className="display text-[clamp(4rem,15vw,12rem)]">{siteConfig.name}</h1>
        <p className="max-w-md font-serif text-2xl italic">{siteConfig.tagline}</p>
        <Button asChild size="lg">
          <Link href="/shop">
            Shop all
            <ArrowRight data-icon="inline-end" aria-hidden="true" />
          </Link>
        </Button>
      </Container>
    </section>
  );
}

/** Organization + WebSite structured data (brand, logo, profiles, site search). */
async function BrandJsonLd() {
  const identity = await getSiteIdentity();
  const logo = BRAND_LOGOS.icon512 ?? BRAND_LOGOS.primary;
  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "Organization",
          name: identity.name,
          legalName: identity.legalName,
          description: identity.description,
          url: siteConfig.url,
          // Only the official artwork, never the placeholder icon.
          ...(logo ? { logo: new URL(logo.src, siteConfig.url).toString() } : {}),
          ...(identity.socialLinks.length ? { sameAs: identity.socialLinks } : {}),
        }}
      />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: identity.name,
          url: siteConfig.url,
          potentialAction: {
            "@type": "SearchAction",
            target: `${new URL("/search", siteConfig.url).toString()}?q={search_term_string}`,
            "query-input": "required name=search_term_string",
          },
        }}
      />
    </>
  );
}

export default async function HomePage() {
  const sections = await getHomepage();
  return (
    <>
      <BrandJsonLd />
      {sections.length > 0 ? <HomeSections sections={sections} /> : <EmptyHomepage />}
    </>
  );
}
