import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { ImageReveal } from "@/components/animations/image-reveal";
import { Reveal } from "@/components/animations/reveal";
import { StaggerGroup, StaggerItem } from "@/components/animations/stagger";
import { TextReveal } from "@/components/animations/text-reveal";
import { Container } from "@/components/shared/container";
import { MediaImage } from "@/components/shared/media-image";
import { Button } from "@/components/ui/button";
import type { ResolvedSection } from "@/lib/storefront/home";
import { cn } from "@/lib/utils";

type EditorialProps = Extract<ResolvedSection, { kind: "editorial" }>;

function EditorialImage({
  media,
  className,
  sizes,
}: {
  media: NonNullable<EditorialProps["media"]>;
  className?: string;
  sizes: string;
}) {
  return (
    <ImageReveal className={className}>
      <MediaImage
        src={media.url}
        alt={media.alt}
        width={media.width}
        height={media.height}
        sizes={sizes}
        className="size-full object-cover"
      />
    </ImageReveal>
  );
}

/**
 * Editorial storytelling. `statement` is the brand-philosophy layout: a
 * large manifesto, a portrait image, and numbered principles. Other layouts
 * pair copy with an image on either side.
 */
export function EditorialSection({
  id,
  heading,
  body,
  cta,
  media,
  layout,
  theme,
  points,
}: EditorialProps) {
  const titleId = `section-${id}`;
  const ctaButton = cta ? (
    <Button asChild variant="link" className="eyebrow">
      <Link href={cta.href}>
        {cta.label}
        <ArrowRight data-icon="inline-end" aria-hidden="true" />
      </Link>
    </Button>
  ) : null;

  if (layout === "statement") {
    return (
      <section
        aria-labelledby={titleId}
        className={cn("py-20 sm:py-32", theme === "dark" && "dark")}
      >
        <Container>
          <div className="grid gap-12 lg:grid-cols-12 lg:gap-16">
            <div className="space-y-8 lg:col-span-7">
              <p className="eyebrow text-muted-foreground">Philosophy</p>
              <TextReveal
                id={titleId}
                text={heading}
                as="h2"
                className="display text-[clamp(3.5rem,11vw,9rem)]"
              />
              {body ? (
                <Reveal>
                  <p className="max-w-2xl font-serif text-[clamp(1.5rem,3.2vw,2.5rem)] leading-[1.2] italic">
                    {body}
                  </p>
                </Reveal>
              ) : null}
              {ctaButton}
            </div>
            {media ? (
              <EditorialImage
                media={media}
                className="aspect-[4/5] lg:col-span-5"
                sizes="(min-width: 1024px) 40vw, 100vw"
              />
            ) : null}
          </div>
          {points.length > 0 ? (
            <StaggerGroup className="mt-16 grid gap-px border-y border-border bg-border sm:mt-24 md:grid-cols-3">
              {points.map((point, index) => (
                <StaggerItem key={point.title} className="bg-background p-6 sm:p-8">
                  <p className="font-mono text-xs text-highlight">
                    {String(index + 1).padStart(2, "0")}
                  </p>
                  <h3 className="display mt-4 text-3xl sm:text-4xl">{point.title}</h3>
                  <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted-foreground">
                    {point.body}
                  </p>
                </StaggerItem>
              ))}
            </StaggerGroup>
          ) : null}
        </Container>
      </section>
    );
  }

  const imageRight = layout === "image-right";
  return (
    <section aria-labelledby={titleId} className={cn("py-16 sm:py-24", theme === "dark" && "dark")}>
      <Container>
        <div
          className={cn(
            "grid items-center gap-10 md:grid-cols-2 lg:gap-16",
            layout === "full-bleed" && "md:grid-cols-1",
          )}
        >
          {media ? (
            <EditorialImage
              media={media}
              className={cn(
                "aspect-[4/5] md:aspect-square",
                imageRight && "md:order-2",
                layout === "full-bleed" && "md:aspect-[21/9]",
              )}
              sizes={layout === "full-bleed" ? "100vw" : "(min-width: 768px) 50vw, 100vw"}
            />
          ) : null}
          <div className="space-y-6">
            <TextReveal
              id={titleId}
              text={heading}
              as="h2"
              className="display text-[clamp(3rem,8vw,6rem)]"
            />
            {body ? (
              <p className="max-w-md text-base leading-relaxed text-muted-foreground">{body}</p>
            ) : null}
            {ctaButton}
          </div>
        </div>
      </Container>
    </section>
  );
}
