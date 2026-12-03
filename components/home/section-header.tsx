import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { SplitText } from "@/components/animations/gsap/split-text";
import { cn } from "@/lib/utils";
import type { Link as LinkData } from "@/lib/storefront/home";

/**
 * Heading row shared by homepage sections: kicker, condensed title, optional
 * "view all". The title is a GSAP masked reveal when the section sits inside a
 * `RevealScope`; on its own it simply renders static.
 */
export function SectionHeader({
  id,
  heading,
  kicker,
  cta,
  className,
}: {
  id: string;
  heading: string;
  kicker?: string | null;
  cta?: LinkData | null;
  className?: string;
}) {
  return (
    <div className={cn("mb-8 flex items-end justify-between gap-6 sm:mb-12", className)}>
      <div className="min-w-0 space-y-3">
        {kicker ? (
          <p data-reveal="fade" className="eyebrow text-muted-foreground">
            {kicker}
          </p>
        ) : null}
        <h2 id={id} data-reveal="split" className="display text-[clamp(2.75rem,8vw,6rem)]">
          <SplitText text={heading} />
        </h2>
      </div>
      {cta ? (
        <Link
          href={cta.href}
          className="eyebrow group/cta hidden shrink-0 items-center gap-2 pb-2 transition-colors hover:text-highlight sm:inline-flex"
        >
          {cta.label}
          <ArrowRight
            aria-hidden="true"
            className="size-3.5 transition-transform duration-200 group-hover/cta:translate-x-1"
          />
        </Link>
      ) : null}
    </div>
  );
}

/** Full-width CTA under a section on small screens (the header link is desktop-only). */
export function MobileSectionCta({ cta }: { cta?: LinkData | null }) {
  if (!cta) return null;
  return (
    <Link
      href={cta.href}
      className="eyebrow mt-8 flex h-12 items-center justify-center gap-2 border border-foreground transition-colors hover:bg-foreground hover:text-background sm:hidden"
    >
      {cta.label}
      <ArrowRight aria-hidden="true" className="size-3.5" />
    </Link>
  );
}
