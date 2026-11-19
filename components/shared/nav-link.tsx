"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

type NavLinkProps = React.ComponentProps<typeof Link> & {
  href: string;
  /** Match nested routes too (e.g. /collections/tees/… keeps "Tees" active). */
  matchNested?: boolean;
};

/** Link that exposes `aria-current="page"` and active styling for the current route. */
export function NavLink({ href, matchNested = true, className, ...props }: NavLinkProps) {
  const pathname = usePathname();
  const path = href.split("?")[0] ?? href;
  const isActive =
    pathname === path || (matchNested && path !== "/" && pathname.startsWith(`${path}/`));

  return (
    <Link
      href={href}
      aria-current={isActive ? "page" : undefined}
      data-active={isActive || undefined}
      className={cn(
        "relative transition-colors hover:text-highlight data-active:text-highlight",
        className,
      )}
      {...props}
    />
  );
}
