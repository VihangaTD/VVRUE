"use client";

import { Ruler } from "lucide-react";
import { useState } from "react";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { cmToInches, inchesToCm } from "@/lib/catalog/variants";
import type { SizeGuideMeasurements } from "@/lib/validations/content";
import { cn } from "@/lib/utils";

export type SizeGuideData = {
  name: string;
  unit: "CM" | "IN";
  description: string | null;
  fitNotes: string | null;
  measurements: SizeGuideMeasurements;
};

type Unit = "CM" | "IN";

function convert(value: number, from: Unit, to: Unit) {
  if (from === to) return value;
  return to === "IN" ? cmToInches(value) : inchesToCm(value);
}

const format = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(1));

/** Measurement table with a cm / in toggle. Values are stored in the guide's own unit. */
export function SizeGuideTable({
  guide,
  highlightSize,
  className,
}: {
  guide: SizeGuideData;
  highlightSize?: string | null;
  className?: string;
}) {
  const [unit, setUnit] = useState<Unit>(guide.unit);
  const label = unit === "CM" ? "cm" : "in";

  return (
    <div className={cn("space-y-4", className)}>
      <div className="flex items-center justify-between gap-4">
        <p className="eyebrow text-muted-foreground">Garment measurements</p>
        <div
          className="inline-flex border border-input p-0.5"
          role="group"
          aria-label="Measurement unit"
        >
          {(["CM", "IN"] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={unit === option}
              onClick={() => setUnit(option)}
              className={cn(
                "eyebrow h-9 min-w-12 px-3 transition-colors duration-200",
                unit === option
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {option === "CM" ? "cm" : "in"}
            </button>
          ))}
        </div>
      </div>
      <div className="-mx-1 overflow-x-auto px-1">
        <table className="w-full min-w-[18rem] text-left text-sm">
          <caption className="sr-only">
            {guide.name}, measurements in {unit === "CM" ? "centimetres" : "inches"}
          </caption>
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className="eyebrow py-2.5 pr-4">
                Size
              </th>
              {guide.measurements.columns.map((column) => (
                <th key={column} scope="col" className="eyebrow py-2.5 pr-4 whitespace-nowrap">
                  {column} <span className="text-muted-foreground normal-case">({label})</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {guide.measurements.rows.map((row) => (
              <tr
                key={row.size}
                className={cn(
                  "border-b border-border/60 transition-colors",
                  highlightSize === row.size && "bg-muted",
                )}
                aria-current={highlightSize === row.size ? "true" : undefined}
              >
                <th scope="row" className="py-2.5 pr-4 font-mono text-xs">
                  {row.size}
                </th>
                {row.values.map((value, index) => (
                  <td key={index} className="py-2.5 pr-4 font-mono text-xs tabular-nums">
                    {format(convert(value, guide.unit, unit))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        Measured flat across the garment. Compare with a piece you already own for the best fit.
      </p>
    </div>
  );
}

/** "Size guide" link that opens a bottom sheet on phones and a side panel from `lg`. */
export function SizeGuideDrawer({
  guide,
  selectedSize,
}: {
  guide: SizeGuideData;
  selectedSize: string | null;
}) {
  return (
    <Sheet>
      <SheetTrigger className="eyebrow inline-flex min-h-11 items-center gap-1.5 underline-offset-4 hover:underline">
        <Ruler aria-hidden="true" className="size-3.5" />
        Size guide
      </SheetTrigger>
      <SheetContent
        side="bottom"
        className="max-h-[85dvh] overflow-y-auto pb-[max(1.5rem,env(safe-area-inset-bottom))] lg:inset-y-0 lg:right-0 lg:left-auto lg:h-full lg:max-h-none lg:w-[30rem] lg:border-t-0 lg:border-l"
      >
        <SheetHeader className="border-b border-border px-5 py-4">
          <SheetTitle className="display text-3xl">Size guide</SheetTitle>
          <SheetDescription className="text-xs text-muted-foreground">
            {guide.name}
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-6 px-5 py-5 text-sm">
          {guide.description || guide.fitNotes ? (
            <div className="space-y-2 leading-relaxed">
              {guide.description ? <p>{guide.description}</p> : null}
              {guide.fitNotes ? <p className="text-muted-foreground">{guide.fitNotes}</p> : null}
            </div>
          ) : null}
          <SizeGuideTable guide={guide} highlightSize={selectedSize} />
        </div>
      </SheetContent>
    </Sheet>
  );
}
