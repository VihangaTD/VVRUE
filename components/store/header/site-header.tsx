import Link from "next/link";

import { StoreLogo } from "@/components/shared/logo";
import { DesktopNav } from "@/components/store/header/desktop-nav";
import { HeaderCart } from "@/components/store/header/header-cart";
import { HeaderFrame } from "@/components/store/header/header-frame";
import { MobileNav } from "@/components/store/header/mobile-nav";
import { SearchButton, SearchOverlay } from "@/components/search/search-overlay";
import { HeaderWishlist } from "@/components/wishlist/header-wishlist";
import type { StoreChrome } from "@/lib/storefront/chrome";

/**
 * Desktop: search · large wordmark · wishlist/bag, with the mega-menu nav row
 * beneath. Mobile: menu · centred logo · search/bag. Server-rendered; only the
 * interactive pieces (nav, drawer, bag, scroll state) are client islands.
 */
export function SiteHeader({ chrome }: { chrome: StoreChrome }) {
  return (
    <HeaderFrame>
      {/* Not `relative`: the mega panel anchors to the sticky header so it spans full width. */}
      <div className="mx-auto max-w-[90rem] px-2 sm:px-4 lg:px-10">
        <div className="grid h-14 grid-cols-[1fr_auto_1fr] items-center transition-[height] duration-300 lg:h-[4.5rem] lg:group-data-scrolled/header:h-14">
          <div className="flex items-center">
            <MobileNav
              items={chrome.headerNav}
              secondary={[
                { label: "Wishlist", href: "/wishlist", external: false, children: [] },
                ...chrome.footer.help,
              ]}
              collections={chrome.featuredCollections}
            />
            <div className="hidden lg:block">
              <SearchButton variant="label" />
            </div>
          </div>

          <Link
            href="/"
            className="justify-self-center px-2 transition-colors hover:text-highlight"
          >
            <StoreLogo
              logo={chrome.logo}
              title={`${chrome.storeName} home`}
              className="h-6 transition-[height] duration-300 lg:h-9 lg:group-data-scrolled/header:h-6"
            />
          </Link>

          <div className="flex items-center justify-end">
            <div className="lg:hidden">
              <SearchButton variant="icon" />
            </div>
            <HeaderWishlist className="hidden size-11 lg:inline-flex" />
            <HeaderCart />
          </div>
        </div>

        <DesktopNav items={chrome.headerNav} collections={chrome.featuredCollections} />
      </div>
      <SearchOverlay />
    </HeaderFrame>
  );
}
