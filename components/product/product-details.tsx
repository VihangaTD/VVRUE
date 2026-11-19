import { ChevronDown } from "lucide-react";
import Link from "next/link";

import { SizeGuideTable, type SizeGuideData } from "@/components/product/size-guide";
import { formatPrice } from "@/lib/format/currency";
import type { SettingValue } from "@/lib/validations/settings";

const FIT_LABELS = {
  OVERSIZED: "Oversized",
  BOXY: "Boxy",
  RELAXED: "Relaxed",
  REGULAR: "Regular",
  SLIM: "Slim",
  CROPPED: "Cropped",
} as const;

const FIT_COPY: Record<keyof typeof FIT_LABELS, string> = {
  OVERSIZED:
    "Cut generously through the body with dropped shoulders. Take your usual size for the intended oversized look, or size down for a closer fit.",
  BOXY: "Wide and slightly cropped. True to size for a square silhouette.",
  RELAXED: "Easy through the chest and body without being oversized. True to size.",
  REGULAR: "A classic, true-to-size fit.",
  SLIM: "Closer to the body. Size up if you're between sizes.",
  CROPPED: "Shorter in the body. True to size for width.",
};

export function Disclosure({
  title,
  children,
  open = false,
}: {
  title: string;
  children: React.ReactNode;
  open?: boolean;
}) {
  return (
    <details className="disclosure group/details border-b border-border" open={open}>
      <summary className="eyebrow flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 outline-offset-2 [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown
          aria-hidden="true"
          className="size-4 shrink-0 transition-transform duration-300 group-open/details:rotate-180"
        />
      </summary>
      <div className="pb-6">{children}</div>
    </details>
  );
}

function DetailRow({ label, value }: { label: string; value: string | null }) {
  if (!value) return null;
  return (
    <div className="grid grid-cols-[7rem_1fr] gap-4 py-3 text-sm">
      <dt className="eyebrow pt-0.5 text-muted-foreground">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

const regionNames = new Intl.DisplayNames(["en"], { type: "region" });

function formatDays(min: number, max: number) {
  return min === max ? `${min} business day${min === 1 ? "" : "s"}` : `${min}–${max} business days`;
}

/** Details, fit, care, and shipping/returns accordions. All copy comes from the product and store settings. */
export function ProductDetails({
  product,
  sizeGuide,
  shipping,
  returns,
}: {
  product: {
    description: string;
    fit: keyof typeof FIT_LABELS;
    material: string | null;
    fabricWeightGsm: number | null;
    washFinish: string | null;
    careInstructions: string | null;
  };
  sizeGuide: SizeGuideData | null;
  shipping: SettingValue<"shipping">;
  returns: { excerpt: string | null; href: string } | null;
}) {
  const careSteps = (product.careInstructions ?? "")
    .split(/(?<=\.)\s+|\n+/)
    .map((step) => step.trim())
    .filter(Boolean);

  return (
    <div className="border-t border-border">
      <Disclosure title="Details" open>
        <p className="mb-4 text-base leading-relaxed">{product.description}</p>
        <dl className="divide-y divide-border border-t border-border">
          <DetailRow label="Fit" value={FIT_LABELS[product.fit]} />
          <DetailRow label="Fabric" value={product.material} />
          <DetailRow
            label="Weight"
            value={product.fabricWeightGsm ? `${product.fabricWeightGsm} gsm` : null}
          />
          <DetailRow label="Finish" value={product.washFinish} />
        </dl>
      </Disclosure>

      <Disclosure title="Size & fit">
        <div className="space-y-5 text-base leading-relaxed">
          <p>
            <span className="font-medium">{FIT_LABELS[product.fit]} fit.</span>{" "}
            <span className="text-muted-foreground">{FIT_COPY[product.fit]}</span>
          </p>
          {sizeGuide ? (
            <>
              {sizeGuide.fitNotes ? (
                <p className="text-muted-foreground">{sizeGuide.fitNotes}</p>
              ) : null}
              <SizeGuideTable guide={sizeGuide} />
            </>
          ) : (
            <p className="text-muted-foreground">
              Measurements for this piece aren&apos;t available yet.
            </p>
          )}
        </div>
      </Disclosure>

      <Disclosure title="Care">
        {careSteps.length > 0 ? (
          <ul className="list-disc space-y-1.5 pl-5 text-base leading-relaxed text-muted-foreground marker:text-foreground/40">
            {careSteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Follow the care label inside the garment.</p>
        )}
      </Disclosure>

      <Disclosure title="Shipping & returns">
        <div className="space-y-5 text-base leading-relaxed">
          <ul className="divide-y divide-border border-y border-border">
            {shipping.methods.map((method) => {
              const free =
                shipping.freeShippingThreshold !== null &&
                method.code === shipping.freeShippingMethodCode;
              return (
                <li key={method.code} className="flex items-baseline justify-between gap-4 py-3">
                  <span>
                    <span className="font-medium">{method.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {formatDays(method.minDays, method.maxDays)}
                      {free && shipping.freeShippingThreshold !== null
                        ? ` · free over ${formatPrice(shipping.freeShippingThreshold, shipping.currency, { compactWholeAmounts: true })}`
                        : ""}
                    </span>
                  </span>
                  <span className="font-mono text-xs">
                    {formatPrice(method.price, shipping.currency)}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="text-muted-foreground">
            Ships to{" "}
            {shipping.allowedCountries.map((code) => regionNames.of(code) ?? code).join(", ")}.{" "}
            <Link href="/pages/shipping" className="text-foreground underline underline-offset-4">
              Shipping details
            </Link>
          </p>
          {returns ? (
            <p className="text-muted-foreground">
              {returns.excerpt}{" "}
              <Link href={returns.href} className="text-foreground underline underline-offset-4">
                Returns policy
              </Link>
            </p>
          ) : null}
        </div>
      </Disclosure>
    </div>
  );
}
