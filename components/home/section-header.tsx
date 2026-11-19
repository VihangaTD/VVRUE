import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { TextReveal } from "@/components/animations/text-reveal";
import { cn } from "@/lib/utils";
import type { Link as LinkData } from "@/lib/storefront/home";

/** Heading row shared by homepage sections: kicker, condensed title, optional "view all". */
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
    <div className={cn("mb-8 flex items-end justify-between gap-6 sm:mb-10", className)}>
      <div className="min-w-0 space-y-3">
        {kicker ? <p className="eyebrow text-muted-foreground">{kicker}</p> : null}
        <TextReveal
          id={id}
          text={heading}
          as="h2"
          className="display text-[clamp(2.75rem,8vw,6rem)]"
        />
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
