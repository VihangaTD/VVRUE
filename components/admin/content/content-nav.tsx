import Link from "next/link";

import { cn } from "@/lib/utils";

const TABS = [
  { key: "overview", label: "Overview", href: "/admin/content" },
  { key: "homepage", label: "Homepage", href: "/admin/content/homepage" },
  { key: "announcements", label: "Announcement bar", href: "/admin/content/announcements" },
  { key: "navigation", label: "Navigation", href: "/admin/content/navigation" },
  { key: "footer", label: "Footer", href: "/admin/content/footer" },
  { key: "pages", label: "Pages", href: "/admin/content/pages" },
] as const;

export type ContentTab = (typeof TABS)[number]["key"];

/** Sub-navigation shared by the content screens. */
export function ContentNav({ current }: { current: ContentTab }) {
  return (
    <nav aria-label="Content sections" className="-mx-1 overflow-x-auto">
      <ul className="flex min-w-max gap-1 border-b border-border px-1">
        {TABS.map((tab) => (
          <li key={tab.key}>
            <Link
              href={tab.href}
              aria-current={tab.key === current ? "page" : undefined}
              className={cn(
                "-mb-px inline-flex h-10 items-center border-b-2 px-3 text-sm whitespace-nowrap",
                tab.key === current
                  ? "border-foreground font-medium"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
