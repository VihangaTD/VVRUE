import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ContactForm } from "@/components/content/contact-form";
import { PageBlocks } from "@/components/content/page-blocks";
import { Container } from "@/components/shared/container";
import { formatLongDate } from "@/lib/format/date";
import { atLeastOne, getContentPageSlugs } from "@/lib/storefront/catalog";
import { getContentPage } from "@/lib/storefront/pages";

// Unknown slugs get a real HTTP 404 from proxy.ts before this page renders;
// notFound() below remains as a safety net (soft 404 with noindex).
export async function generateStaticParams() {
  return atLeastOne(
    (await getContentPageSlugs()).map((slug) => ({ slug })),
    { slug: "__none__" },
  );
}

export async function generateMetadata({ params }: PageProps<"/pages/[slug]">): Promise<Metadata> {
  const page = await getContentPage((await params).slug);
  if (!page) return {};
  return {
    title: page.seoTitle ?? page.title,
    description: page.seoDescription ?? page.excerpt ?? undefined,
    alternates: { canonical: `/pages/${page.slug}` },
  };
}

export default async function ContentPage({ params }: PageProps<"/pages/[slug]">) {
  const page = await getContentPage((await params).slug);
  if (!page) notFound();

  return (
    <article>
      <header className="border-b border-border">
        <Container size="narrow" className="py-12 sm:py-16">
          <h1 className="display text-[clamp(3rem,10vw,6.5rem)]">{page.title}</h1>
          {page.excerpt ? (
            <p className="mt-4 font-serif text-xl text-muted-foreground italic">{page.excerpt}</p>
          ) : null}
        </Container>
      </header>
      <Container size="narrow" className="py-12 sm:py-16">
        <PageBlocks blocks={page.blocks} />
        {/* The contact page always has the form, even if its CMS blocks omit the contact block. */}
        {page.slug === "contact" && !page.blocks.some((block) => block.type === "contact") ? (
          <div className="mt-10">
            <ContactForm headingLevel="h2" />
          </div>
        ) : null}
        <p className="eyebrow mt-12 border-t border-border pt-6 text-muted-foreground">
          Updated{" "}
          <time dateTime={page.updatedAt.toISOString()}>{formatLongDate(page.updatedAt)}</time>
        </p>
      </Container>
    </article>
  );
}
