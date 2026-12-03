import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import Link from "next/link";

import { cn } from "@/lib/utils";

/**
 * One headline figure. `change` is the percentage vs the previous period, or
 * null when there's nothing to compare with (shown as "no prior data").
 */
export function KpiCard({
  label,
  value,
  hint,
  change,
  href,
  tone = "default",
  icon: Icon,
}: {
  label: string;
  value: string;
  hint?: React.ReactNode;
  change?: number | null;
  href?: string;
  tone?: "default" | "warning";
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
}) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className="pt-1 text-xs font-medium text-muted-foreground">{label}</p>
        <span
          className={cn(
            "grid size-8 shrink-0 place-items-center border",
            tone === "warning"
              ? "border-highlight/30 bg-highlight/10 text-highlight"
              : "border-border bg-muted/60 text-muted-foreground",
          )}
        >
          <Icon aria-hidden className="size-4" />
        </span>
      </div>
      <p className="mt-1 font-mono text-[1.75rem] leading-tight font-medium tracking-tight tabular-nums">
        {value}
      </p>
      <div className="mt-1.5 flex min-h-5 flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
        {change !== undefined ? (
          change === null ? (
            <span className="inline-flex items-center gap-1">
              <Minus aria-hidden="true" className="size-3" />
              no prior data
            </span>
          ) : (
            <span
              className={cn(
                "inline-flex items-center gap-0.5 font-medium",
                change > 0
                  ? "text-success"
                  : change < 0
                    ? "text-destructive"
                    : "text-muted-foreground",
              )}
            >
              {change > 0 ? (
                <ArrowUpRight aria-hidden="true" className="size-3" />
              ) : change < 0 ? (
                <ArrowDownRight aria-hidden="true" className="size-3" />
              ) : null}
              {change > 0 ? "+" : ""}
              {change}%<span className="sr-only"> vs previous period</span>
            </span>
          )
        ) : null}
        {hint ? <span>{hint}</span> : null}
      </div>
    </>
  );
  const className = cn(
    "block border border-border bg-card p-4 sm:p-5",
    tone === "warning" && "border-highlight/40",
    href &&
      "transition-[border-color,box-shadow] duration-200 hover:border-foreground/40 hover:shadow-[0_10px_24px_-18px_rgb(24_24_23/0.45)]",
  );
  return href ? (
    <Link href={href} className={className}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}
