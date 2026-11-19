import { formatPrice, getDiscountPercent } from "@/lib/format/currency";
import { cn } from "@/lib/utils";

type PriceProps = {
  /** Integer minor units, resolved on the server. */
  amount: number;
  currency: string;
  /** Original price in minor units; shown struck through when higher. */
  compareAtAmount?: number | null;
  className?: string;
};

/** Displays a server-provided price with optional sale comparison. */
export function Price({ amount, currency, compareAtAmount, className }: PriceProps) {
  const onSale = compareAtAmount != null && compareAtAmount > amount;

  return (
    <span className={cn("inline-flex items-baseline gap-2 font-mono text-sm", className)}>
      <span className={cn(onSale && "text-highlight")}>
        {onSale ? <span className="sr-only">Sale price </span> : null}
        {formatPrice(amount, currency)}
      </span>
      {onSale ? (
        <>
          <s className="text-muted-foreground">
            <span className="sr-only">Original price </span>
            {formatPrice(compareAtAmount, currency)}
          </s>
          <span className="eyebrow text-highlight">
            −{getDiscountPercent(compareAtAmount, amount)}%
          </span>
        </>
      ) : null}
    </span>
  );
}
