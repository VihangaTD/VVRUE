import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

type EmptyStateProps = {
  title: string;
  description?: string;
  icon?: LucideIcon;
  /** Primary call to action (e.g. a Button or Link). */
  action?: React.ReactNode;
  /**
   * `editorial` for the storefront: poster-scale title, serif line, and a
   * short rise-in, on open page space. `default` (admin) is the compact dashed box.
   */
  tone?: "default" | "editorial";
  className?: string;
};

/** Consistent "nothing here yet" block for lists, carts, tables, and searches. */
export function EmptyState({
  title,
  description,
  icon: Icon,
  action,
  tone = "default",
  className,
}: EmptyStateProps) {
  const editorial = tone === "editorial";
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center text-center",
        editorial
          ? "gap-6 px-6 py-20 motion-safe:animate-rise sm:py-28"
          : "gap-4 border border-dashed border-border px-6 py-16",
        className,
      )}
    >
      {Icon ? (
        editorial ? (
          <span className="grid size-14 place-items-center rounded-full border border-border">
            <Icon aria-hidden="true" className="size-6 text-muted-foreground" strokeWidth={1.25} />
          </span>
        ) : (
          <Icon aria-hidden="true" className="size-8 text-muted-foreground" strokeWidth={1.5} />
        )
      ) : null}
      <div className={cn("space-y-2", editorial ? "max-w-md space-y-3" : "max-w-sm")}>
        <h2 className={editorial ? "display text-[clamp(2.75rem,7vw,4.5rem)]" : "display text-3xl"}>
          {title}
        </h2>
        {description ? (
          <p
            className={
              editorial
                ? "font-serif text-xl leading-snug text-muted-foreground italic"
                : "text-sm text-muted-foreground"
            }
          >
            {description}
          </p>
        ) : null}
      </div>
      {action}
    </div>
  );
}
