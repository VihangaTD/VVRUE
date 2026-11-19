import Link from "next/link";

import { JsonLd } from "@/components/seo/json-ld";
import { siteConfig } from "@/lib/site-config";
import { cn } from "@/lib/utils";

export type Crumb = { name: string; href: string };

/** schema.org BreadcrumbList for a trail (also used where the trail isn't shown). */
export function breadcrumbJsonLd(items: Crumb[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: new URL(item.href, siteConfig.url).toString(),
    })),
  };
}

/**
 * Visible breadcrumb trail plus matching BreadcrumbList structured data.
 * The last crumb is the current page (not a link).
 */
export function Breadcrumbs({ items, className }: { items: Crumb[]; className?: string }) {
  return (
    <>
      <JsonLd data={breadcrumbJsonLd(items)} />
      <nav aria-label="Breadcrumb" className={cn("eyebrow text-muted-foreground", className)}>
        {/* One line: the current page truncates instead of wrapping under the trail. */}
        <ol className="flex items-center gap-2">
          {items.map((item, index) => {
            const last = index === items.length - 1;
            return (
              <li
                key={item.href}
                className={cn("flex items-center gap-2", last ? "min-w-0" : "shrink-0")}
              >
                {index > 0 ? <span aria-hidden="true">/</span> : null}
                {last ? (
                  <span aria-current="page" className="truncate text-foreground">
                    {item.name}
                  </span>
                ) : (
                  <Link href={item.href} className="hover:text-foreground">
                    {item.name}
                  </Link>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
    </>
  );
}
