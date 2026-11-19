import { Lock, ShoppingBag } from "lucide-react";
import Link from "next/link";

import { Container } from "@/components/shared/container";
import { BrandLogo } from "@/components/shared/logo";
import { BRAND } from "@/lib/brand";
import { SkipLink } from "@/components/shared/skip-link";

/**
 * Focused layout for checkout and order pages: no navigation, promos, or
 * footer clutter, just a way home, a way back to the bag, and policy links.
 */
export default function CheckoutLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SkipLink />
      <header className="border-b border-border bg-background pt-[env(safe-area-inset-top)]">
        <Container className="flex h-16 max-w-6xl items-center justify-between gap-4">
          <Link
            href="/"
            aria-label={`${BRAND.name} home`}
            className="-ml-2 grid h-11 place-items-center px-2"
          >
            <BrandLogo className="h-6 sm:h-7" title="" />
          </Link>
          <p className="eyebrow hidden items-center gap-2 text-muted-foreground sm:inline-flex">
            <Lock aria-hidden="true" className="size-3.5" />
            Secure checkout
          </p>
          <Link
            href="/cart"
            className="eyebrow -mr-2 inline-flex min-h-11 items-center gap-2 px-2 underline-offset-4 hover:underline"
          >
            <ShoppingBag aria-hidden="true" className="size-4" />
            Bag
          </Link>
        </Container>
      </header>
      <main id="main-content" tabIndex={-1} className="flex flex-1 flex-col outline-none">
        {children}
      </main>
      <footer className="border-t border-border py-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <Container className="max-w-6xl">
          <nav aria-label="Policies">
            <ul className="eyebrow flex flex-wrap gap-x-6 gap-y-2 text-muted-foreground">
              {[
                ["Shipping", "/pages/shipping"],
                ["Returns", "/pages/returns"],
                ["Privacy", "/pages/privacy"],
                ["Terms", "/pages/terms"],
                ["Contact", "/pages/contact"],
              ].map(([label, href]) => (
                <li key={href}>
                  <Link
                    href={href ?? "/"}
                    className="inline-flex min-h-8 items-center hover:text-foreground"
                  >
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </Container>
      </footer>
    </>
  );
}
