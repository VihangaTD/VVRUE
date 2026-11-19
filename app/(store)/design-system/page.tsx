import { ArrowRight, Heart, Menu, Search, ShoppingBag, X } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { BRAND } from "@/lib/brand";
import { ImageReveal } from "@/components/animations/image-reveal";
import { Marquee } from "@/components/animations/marquee";
import { Reveal } from "@/components/animations/reveal";
import { StaggerGroup, StaggerItem } from "@/components/animations/stagger";
import { TextReveal } from "@/components/animations/text-reveal";
import {
  ButtonStatesDemo,
  CartDrawerDemo,
  FormDemo,
  MotionDemo,
} from "@/components/showcase/showcase-demos";
import { Container } from "@/components/shared/container";
import { EmptyState } from "@/components/shared/empty-state";
import { MediaImage } from "@/components/shared/media-image";
import { Price } from "@/components/shared/price";
import { StatusBadge } from "@/components/shared/status-badge";
import { ProductCard } from "@/components/store/product-card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { FULFILLMENT_STATUSES, ORDER_STATUSES, PAYMENT_STATUSES } from "@/lib/format/order-status";
import { getShowcaseData, isShowcaseEnabled } from "@/lib/storefront/showcase";

export const metadata: Metadata = {
  title: "Design system",
  description: `Internal reference for the ${BRAND.name} storefront design system.`,
  robots: { index: false, follow: false },
};

const sections = [
  ["colour", "Colour"],
  ["type", "Type"],
  ["buttons", "Buttons"],
  ["badges", "Badges"],
  ["forms", "Forms"],
  ["products", "Products"],
  ["editorial", "Editorial"],
  ["motion", "Motion"],
  ["drawers", "Drawers"],
  ["states", "States"],
] as const;

const brand = [
  { name: "Washed Black", token: "ink", hex: "#181817", text: "text-cream" },
  { name: "Vintage Cream", token: "cream", hex: "#EDE5D6", text: "text-ink" },
  { name: "Faded Olive", token: "olive", hex: "#777B63", text: "text-cream" },
  { name: "Burnt Rust", token: "rust", hex: "#A44C32", text: "text-cream" },
  { name: "Dusty Taupe", token: "taupe", hex: "#B6AA98", text: "text-ink" },
] as const;

const semantic = [
  ["background", "bg-background", "text-foreground"],
  ["card", "bg-card", "text-card-foreground"],
  ["muted", "bg-muted", "text-muted-foreground"],
  ["primary", "bg-primary", "text-primary-foreground"],
  ["highlight", "bg-highlight", "text-highlight-foreground"],
  ["destructive", "bg-destructive", "text-cream"],
  ["success", "bg-success", "text-cream"],
  ["warning", "bg-warning", "text-cream"],
  ["info", "bg-info", "text-cream"],
] as const;

function Section({
  id,
  title,
  description,
  children,
  dark = false,
}: {
  id: string;
  title: string;
  description?: string;
  children: React.ReactNode;
  dark?: boolean;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={dark ? "dark py-16 sm:py-24" : "py-16 sm:py-24"}
    >
      <Container>
        <div className="mb-10 max-w-2xl space-y-3">
          <h2 id={`${id}-title`} className="display text-5xl sm:text-6xl">
            {title}
          </h2>
          {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
        </div>
        {children}
      </Container>
    </section>
  );
}

export default async function DesignSystemPage() {
  if (!isShowcaseEnabled) notFound();
  const data = await getShowcaseData();
  const editorial = data.collections[0];

  return (
    <>
      <section className="border-b border-border py-16 sm:py-24">
        <Container className="space-y-6">
          <p className="eyebrow text-muted-foreground">Internal · not indexed</p>
          <TextReveal
            text={`${BRAND.name} design system`}
            as="h1"
            trigger="mount"
            className="display text-[clamp(3.5rem,12vw,9rem)] tracking-tightest"
          />
          <p className="max-w-xl font-serif text-2xl italic sm:text-3xl">
            Washed black on vintage cream. Condensed headlines, quiet details, motion that gets out
            of the way.
          </p>
        </Container>
      </section>

      <nav aria-label="Design system sections" className="border-b border-border">
        <Container className="flex [scrollbar-width:none] gap-6 overflow-x-auto py-3">
          {sections.map(([id, label]) => (
            <a
              key={id}
              href={`#${id}`}
              className="eyebrow shrink-0 py-1 transition-colors hover:text-highlight"
            >
              {label}
            </a>
          ))}
        </Container>
      </nav>

      <Section
        id="colour"
        title="Colour"
        description="Five brand colours mapped to semantic tokens. Small text never uses plain Faded Olive (3.5:1); muted text uses olive-ink (5.8:1)."
      >
        <ul className="grid grid-cols-2 gap-px bg-border sm:grid-cols-3 lg:grid-cols-5">
          {brand.map((color) => (
            <li
              key={color.token}
              className={`${color.text} flex aspect-square flex-col justify-end p-4`}
              style={{ backgroundColor: color.hex }}
            >
              <span className="display text-2xl">{color.name}</span>
              <span className="font-mono text-xs opacity-80">
                {color.hex} · {color.token}
              </span>
            </li>
          ))}
        </ul>
        <ul className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {semantic.map(([name, bg, fg]) => (
            <li key={name} className={`${bg} ${fg} border border-border p-4`}>
              <span className="eyebrow">{name}</span>
              <span className="mt-6 block font-mono text-[0.75rem] opacity-80">{bg}</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section
        id="type"
        title="Type"
        description="Anton for poster headlines, Archivo for reading, Instrument Serif for editorial asides, JetBrains Mono for labels and prices."
      >
        <div className="divide-y divide-border border-y border-border">
          {[
            [
              "Display / clamp 4.5–13rem",
              <p key="d" className="display text-[clamp(3rem,10vw,8rem)]">
                Worn in
              </p>,
            ],
            [
              "Heading 1 / 6xl",
              <p key="h1" className="display text-6xl">
                Archive drop 01
              </p>,
            ],
            [
              "Heading 2 / 4xl",
              <p key="h2" className="display text-4xl">
                The washed series
              </p>,
            ],
            [
              "Serif / 3xl italic",
              <p key="s" className="font-serif text-3xl italic">
                Built to fade well.
              </p>,
            ],
            [
              "Body / base",
              <p key="b" className="max-w-prose text-base">
                Dense 260 gsm organic cotton jersey with dropped shoulders and a thick ribbed collar
                that holds its shape.
              </p>,
            ],
            [
              "Small / sm muted",
              <p key="sm" className="text-sm text-muted-foreground">
                Machine wash cold, inside out.
              </p>,
            ],
            [
              "Eyebrow / mono 11px",
              <p key="e" className="eyebrow">
                Size · M · In stock
              </p>,
            ],
          ].map(([label, sample]) => (
            <div
              key={label as string}
              className="grid gap-2 py-6 md:grid-cols-[14rem_1fr] md:items-baseline"
            >
              <p className="eyebrow text-muted-foreground">{label}</p>
              {sample}
            </div>
          ))}
        </div>
      </Section>

      <Section
        id="buttons"
        title="Buttons"
        description="40px default height (48px large, 44px icon in the header). Hover lightens, press scales to 97%, trailing arrows nudge forward."
      >
        <div className="space-y-8">
          <div className="flex flex-wrap items-center gap-3">
            <Button>Primary</Button>
            <Button variant="highlight">Highlight</Button>
            <Button variant="outline">Outline</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="link">Link</Button>
            <Button variant="destructive">Destructive</Button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button size="lg">
              Shop the drop
              <ArrowRight data-icon="inline-end" aria-hidden="true" />
            </Button>
            <Button size="sm">Small</Button>
            <Button size="xs">Extra small</Button>
            <Button size="icon" variant="outline" aria-label="Wishlist">
              <Heart aria-hidden="true" />
            </Button>
          </div>
          <ButtonStatesDemo />
          <div className="flex flex-wrap items-center gap-4 text-muted-foreground">
            {[Search, Heart, ShoppingBag, Menu, X, ArrowRight].map((Icon, index) => (
              <Icon key={index} aria-hidden="true" className="size-5" />
            ))}
            <span className="eyebrow">Lucide · 20px in chrome, 16px inline</span>
          </div>
        </div>
      </Section>

      <Section
        id="badges"
        title="Badges & prices"
        description="Status is always written out — colour is reinforcement, never the only signal."
      >
        <div className="space-y-6">
          {[
            [
              "Order",
              ORDER_STATUSES.map((status) => (
                <StatusBadge key={status} kind="order" status={status} />
              )),
            ],
            [
              "Payment",
              PAYMENT_STATUSES.map((status) => (
                <StatusBadge key={status} kind="payment" status={status} />
              )),
            ],
            [
              "Fulfillment",
              FULFILLMENT_STATUSES.map((status) => (
                <StatusBadge key={status} kind="fulfillment" status={status} />
              )),
            ],
          ].map(([label, badges]) => (
            <div key={label as string} className="flex flex-wrap items-center gap-2">
              <span className="eyebrow w-28 text-muted-foreground">{label}</span>
              {badges}
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-2">
            <span className="eyebrow w-28 text-muted-foreground">Product</span>
            <span className="eyebrow bg-primary px-2 py-1 text-primary-foreground">New</span>
            <span className="eyebrow bg-highlight px-2 py-1 text-highlight-foreground">−20%</span>
            <span className="eyebrow border border-border px-2 py-1">Sold out</span>
          </div>
          <div className="flex flex-wrap items-center gap-6">
            <span className="eyebrow w-28 text-muted-foreground">Price</span>
            <Price amount={4800} currency="USD" />
            <Price amount={5200} compareAtAmount={6500} currency="USD" />
          </div>
        </div>
      </Section>

      <Section
        id="forms"
        title="Forms"
        description="44px fields with 16px text on mobile (no iOS zoom), visible labels, and errors tied to inputs with aria-describedby."
      >
        <FormDemo />
      </Section>

      <Section
        id="products"
        title="Product cards"
        description="Live catalog data. Hover swaps to the back view with a gentle zoom (hover devices only). Grid entries stagger in at 50ms."
      >
        <StaggerGroup className="grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-3 lg:grid-cols-4">
          {data.products.map((product, index) => (
            <StaggerItem key={product.id}>
              <ProductCard product={product} priority={index < 2} />
            </StaggerItem>
          ))}
        </StaggerGroup>
      </Section>

      {editorial ? (
        <Section
          id="editorial"
          title="Editorial"
          description="Dark sections tell collection stories: add `dark` to any wrapper to invert every token."
          dark
        >
          <div className="grid items-center gap-10 lg:grid-cols-[1.4fr_1fr]">
            {editorial.image ? (
              <ImageReveal className="aspect-[16/10]">
                <MediaImage
                  src={editorial.image.url}
                  alt={editorial.image.alt ?? editorial.name}
                  width={editorial.image.width ?? 1600}
                  height={editorial.image.height ?? 900}
                  sizes="(min-width: 1024px) 55vw, 100vw"
                  className="size-full object-cover"
                />
              </ImageReveal>
            ) : null}
            <Reveal className="space-y-5">
              <p className="eyebrow text-highlight">Collection</p>
              <TextReveal text={editorial.name} as="h3" className="display text-5xl sm:text-7xl" />
              {editorial.description ? (
                <p className="max-w-md text-sm text-muted-foreground">{editorial.description}</p>
              ) : null}
              <Button asChild variant="outline">
                <Link href={`/collections/${editorial.slug}`}>
                  Explore
                  <ArrowRight data-icon="inline-end" aria-hidden="true" />
                </Link>
              </Button>
            </Reveal>
          </div>
          <Marquee
            items={["Heavyweight cotton", "Garment washed", "Oversized cuts", "Small batch drops"]}
            className="display mt-16 border-y border-border py-5 text-3xl sm:text-4xl"
            duration={30}
          />
        </Section>
      ) : null}

      <Section
        id="motion"
        title="Motion"
        description="150–400ms, ease-out-expo, transform + opacity only. Reduced motion removes travel, wipes, and marquees; content is never hidden behind an animation."
      >
        <MotionDemo image={editorial?.image ?? null} />
        <dl className="mt-12 grid gap-px bg-border sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Tap / hover", "150–200ms"],
            ["Mega menu", "200ms fade + slide"],
            ["Drawers", "320–340ms slide"],
            ["Page enter", "320ms rise"],
          ].map(([term, value]) => (
            <div key={term} className="bg-background p-5">
              <dt className="eyebrow text-muted-foreground">{term}</dt>
              <dd className="mt-2 font-mono text-sm">{value}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section
        id="drawers"
        title="Drawers"
        description="The bag slides in from the right and the mobile menu from the left (open it from the header below 1024px). Both trap focus, close on Escape, and respect safe areas."
      >
        <CartDrawerDemo {...data.sampleBag} />
        <p className="mt-4 text-xs text-muted-foreground">
          Sample bag lines are real products priced by the server checkout quote.
        </p>
      </Section>

      <Section
        id="states"
        title="States"
        description="Loading, empty, and error states share one visual language."
      >
        <div className="grid gap-8 lg:grid-cols-3">
          <div className="space-y-3" aria-hidden="true">
            <p className="eyebrow text-muted-foreground">Loading</p>
            <Skeleton className="aspect-[4/5] w-full" />
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-1/3" />
          </div>
          <div className="space-y-3">
            <p className="eyebrow text-muted-foreground">Empty</p>
            <EmptyState
              title="No results"
              description="Try a different size or colour."
              icon={Search}
            />
          </div>
          <div className="space-y-3">
            <p className="eyebrow text-muted-foreground">Error</p>
            <div
              role="alert"
              className="flex flex-col items-center gap-3 border border-destructive/30 bg-destructive/5 px-6 py-12 text-center"
            >
              <p className="eyebrow text-destructive">Error</p>
              <p className="display text-3xl">Couldn&apos;t load products</p>
              <p className="text-sm text-muted-foreground">Check your connection and try again.</p>
            </div>
          </div>
        </div>
      </Section>
    </>
  );
}
