import { RevealScope } from "@/components/animations/gsap/reveal-scope";
import { MobileSectionCta, SectionHeader } from "@/components/home/section-header";
import { Container } from "@/components/shared/container";
import { ProductGrid } from "@/components/store/product-grid";
import type { ProductCard as ProductCardData } from "@/lib/services/catalog";
import type { Link } from "@/lib/storefront/home";

export function ProductSection({
  id,
  heading,
  subheading,
  cta,
  layout,
  products,
}: {
  id: string;
  heading: string;
  subheading: string | null;
  cta: Link | null;
  layout: "grid" | "rail";
  products: ProductCardData[];
}) {
  const titleId = `section-${id}`;
  return (
    <RevealScope as="section" aria-labelledby={titleId} className="py-16 sm:py-24">
      <Container>
        <SectionHeader id={titleId} heading={heading} kicker={subheading} cta={cta} />
        <ProductGrid products={products} layout={layout} label={heading} />
        <MobileSectionCta cta={cta} />
      </Container>
    </RevealScope>
  );
}
