import { Star } from "lucide-react";

import { cn } from "@/lib/utils";

/** Read-only star rating with a text equivalent for assistive tech. */
export function StarRating({ rating, className }: { rating: number; className?: string }) {
  const rounded = Math.round(rating * 2) / 2;
  return (
    <span
      className={cn("inline-flex items-center gap-0.5", className)}
      role="img"
      aria-label={`Rated ${rating} out of 5`}
    >
      {[1, 2, 3, 4, 5].map((value) => (
        <Star
          key={value}
          aria-hidden="true"
          className={cn("size-3.5", value <= rounded ? "fill-current" : "opacity-30")}
          strokeWidth={1.5}
        />
      ))}
    </span>
  );
}
