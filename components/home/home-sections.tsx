import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { BrandMarquee } from "@/components/home/brand-marquee";
import { CategoryTiles } from "@/components/home/category-tiles";
import { CollectionStory } from "@/components/home/collection-story";
import { EditorialSection } from "@/components/home/editorial-section";
import { Hero } from "@/components/home/hero";
import { NewsletterSection } from "@/components/home/newsletter-section";
import { ProductSection } from "@/components/home/product-section";
import { ReviewsSection } from "@/components/home/reviews-section";
import { Container } from "@/components/shared/container";
import { Button } from "@/components/ui/button";
import type { ResolvedSection } from "@/lib/storefront/home";
import { cn } from "@/lib/utils";

function PromoBanner({ heading, body, cta, theme }: Extract<ResolvedSection, { kind: "banner" }>) {
  return (
    <section
      className={cn(
        "py-12 sm:py-16",
        theme === "dark" && "dark bg-background",
        theme === "rust" && "bg-highlight text-highlight-foreground",
      )}
    >
      <Container className="flex flex-col items-start justify-between gap-6 md:flex-row md:items-end">
        <div className="space-y-3">
          <h2 className="display text-[clamp(2.5rem,7vw,5rem)]">{heading}</h2>
          {body ? <p className="max-w-lg text-sm opacity-85">{body}</p> : null}
        </div>
        {cta ? (
          <Button asChild variant="outline" className="border-current">
            <Link href={cta.href}>
              {cta.label}
              <ArrowRight data-icon="inline-end" aria-hidden="true" />
            </Link>
          </Button>
        ) : null}
      </Container>
    </section>
  );
}

/** Maps CMS section kinds to components, preserving the configured order. */
export function HomeSections({ sections }: { sections: ResolvedSection[] }) {
  return (
    <>
      {sections.map((section) => {
        switch (section.kind) {
          case "hero":
            return <Hero key={section.id} {...section} />;
          case "marquee":
            return <BrandMarquee key={section.id} {...section} />;
          case "products":
            return <ProductSection key={section.id} {...section} />;
          case "categories":
            return <CategoryTiles key={section.id} {...section} />;
          case "collection":
            return <CollectionStory key={section.id} {...section} />;
          case "editorial":
            return <EditorialSection key={section.id} {...section} />;
          case "reviews":
            return <ReviewsSection key={section.id} {...section} />;
          case "newsletter":
            return (
              <NewsletterSection
                key={section.id}
                heading={section.heading}
                body={section.body}
                source={section.source}
                copy={section.copy}
              />
            );
          case "banner":
            return <PromoBanner key={section.id} {...section} />;
        }
      })}
    </>
  );
}
