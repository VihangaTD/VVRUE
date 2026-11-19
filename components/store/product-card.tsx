import Link from "next/link";

import { MediaImage } from "@/components/shared/media-image";
import { WishlistButton } from "@/components/wishlist/wishlist-button";
import { productImageAlt } from "@/lib/format/alt";
import { formatPrice, getDiscountPercent } from "@/lib/format/currency";
import type { ProductCard as ProductCardData } from "@/lib/services/catalog";
import { cn } from "@/lib/utils";

type ProductCardProps = {
  product: ProductCardData;
  /** Set for the first row of a grid so the image is fetched eagerly. */
  priority?: boolean;
  sizes?: string;
  className?: string;
  /** Colour slugs from an active filter; the card shows the first matching colourway. */
  preferredColors?: readonly string[];
};

/** Swatches shown on a card; the rest collapse into "+N". */
const MAX_SWATCHES = 4;

const toSlug = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

function pickImages(product: ProductCardData, preferredColors: readonly string[] = []) {
  const primaryColor =
    product.colors.find((color) => preferredColors.includes(toSlug(color.name)))?.name ??
    product.colors[0]?.name;
  const forColor = product.images.filter(
    (image) => image.color === primaryColor || image.color === null,
  );
  const front = forColor.find((image) => image.type === "FRONT") ?? product.images[0];
  const back = forColor.find((image) => image.type === "BACK" && image.id !== front?.id);
  return { front, back };
}

/**
 * Catalog tile. The hover swap (front → back view), zoom, and size run are
 * CSS-only, apply only on hover-capable devices, and the zoom is skipped under
 * reduced motion. Name on its own line, so sale prices never truncate it.
 * All prices are server-resolved; the wishlist heart is the only client island.
 */
export function ProductCard({
  product,
  priority = false,
  sizes = "(min-width: 1280px) 22vw, (min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw",
  className,
  preferredColors,
}: ProductCardProps) {
  const { front, back } = pickImages(product, preferredColors);
  const discount = product.compareAtPrice
    ? getDiscountPercent(product.compareAtPrice, product.priceMin)
    : 0;
  const badges = [
    ...(product.isSoldOut
      ? [{ label: "Sold out", className: "bg-background text-foreground" }]
      : []),
    ...(discount > 0
      ? [{ label: `−${discount}%`, className: "bg-highlight text-highlight-foreground" }]
      : []),
    ...(!product.isSoldOut && discount === 0 && product.isNewArrival
      ? [{ label: "New", className: "bg-primary text-primary-foreground" }]
      : []),
  ];

  const priceLabel =
    product.priceMin === product.priceMax
      ? formatPrice(product.priceMin, product.currency)
      : `From ${formatPrice(product.priceMin, product.currency)}`;

  const swatches = product.colors.slice(0, MAX_SWATCHES);
  const moreColors = product.colors.length - swatches.length;

  return (
    <article className={cn("group/card relative", className)}>
      <Link href={`/products/${product.slug}`} className="block focus-visible:outline-offset-4">
        {/* Touch screens get a brief press response in place of hover. */}
        <div className="relative aspect-[4/5] overflow-hidden bg-muted transition-transform duration-200 ease-out-expo [@media(hover:none)]:group-active/card:scale-[0.985]">
          {front ? (
            <MediaImage
              src={front.mediaAsset.url}
              alt={productImageAlt(front, product.name)}
              fill
              sizes={sizes}
              priority={priority}
              className={cn(
                "object-cover transition-[opacity,transform] duration-700 ease-out-expo motion-safe:group-hover/card:scale-[1.035]",
                back && "group-hover/card:opacity-0",
                product.isSoldOut && "opacity-70",
              )}
            />
          ) : null}
          {back ? (
            <MediaImage
              src={back.mediaAsset.url}
              alt=""
              fill
              sizes={sizes}
              className="object-cover opacity-0 transition-[opacity,transform] duration-700 ease-out-expo group-hover/card:opacity-100 motion-safe:group-hover/card:scale-[1.035]"
            />
          ) : null}
          {badges.length > 0 ? (
            <ul
              className="absolute top-3 left-3 flex flex-col items-start gap-1"
              aria-label="Product status"
            >
              {badges.map((badge) => (
                <li key={badge.label} className={cn("eyebrow px-2 py-1", badge.className)}>
                  {badge.label}
                </li>
              ))}
            </ul>
          ) : null}
          {/* Size run on hover (pointer devices only). Decorative: the product
              page lists sizes with their stock, so it's kept out of the link name. */}
          {product.sizes.length > 0 && !product.isSoldOut ? (
            <p
              aria-hidden="true"
              className="eyebrow pointer-events-none absolute inset-x-0 bottom-0 hidden translate-y-full justify-center gap-3 bg-background/90 py-2.5 text-[0.75rem] backdrop-blur-sm transition-transform duration-300 ease-out-expo group-hover/card:translate-y-0 [@media(hover:hover)]:flex"
            >
              {product.sizes.map((size) => (
                <span key={size}>{size}</span>
              ))}
            </p>
          ) : null}
        </div>

        <div className="mt-3.5 space-y-2">
          {/* Two lines on narrow phone cards, one line (truncated) from `sm`. */}
          <h3 className="line-clamp-2 text-base leading-snug font-medium transition-colors duration-200 group-hover/card:text-highlight sm:line-clamp-1 sm:text-[1.0625rem]">
            {product.name}
          </h3>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
            <p className="min-w-0 font-mono text-sm">
              {product.isOnSale && product.compareAtPrice ? (
                <>
                  <span className="sr-only">Sale price </span>
                  <span className="text-highlight">{priceLabel}</span>
                  <span className="sr-only">, was </span>
                  <s className="ml-1.5 text-muted-foreground">
                    {formatPrice(product.compareAtPrice, product.currency)}
                  </s>
                </>
              ) : (
                <span>{priceLabel}</span>
              )}
            </p>
            {swatches.length > 0 ? (
              <ul className="flex shrink-0 items-center gap-1.5" aria-label="Available colours">
                {swatches.map((color) => (
                  <li
                    key={color.name}
                    title={color.name}
                    className="size-3.5 rounded-full border border-foreground/20"
                    style={{ backgroundColor: color.hex ?? undefined }}
                  >
                    <span className="sr-only">{color.name}</span>
                  </li>
                ))}
                {moreColors > 0 ? (
                  <li className="font-mono text-[0.75rem] text-muted-foreground">
                    +{moreColors}
                    <span className="sr-only"> more</span>
                  </li>
                ) : null}
              </ul>
            ) : null}
          </div>
        </div>
      </Link>
      {/* Outside the link so it's a separate control (no nested interactive elements). */}
      <WishlistButton
        productId={product.id}
        productName={product.name}
        className="absolute top-1.5 right-1.5 z-10"
      />
    </article>
  );
}
