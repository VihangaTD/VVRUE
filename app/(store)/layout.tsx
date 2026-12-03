import { ScrollTriggerSync } from "@/components/animations/gsap/scroll-trigger-sync";
import { SkipLink } from "@/components/shared/skip-link";
import { AnnouncementBar } from "@/components/store/header/announcement-bar";
import { SiteHeader } from "@/components/store/header/site-header";
import { PreviewBar } from "@/components/store/preview-bar";
import { SiteFooter } from "@/components/store/site-footer";
import { WishlistHydrator } from "@/components/wishlist/wishlist-hydrator";
import { getStoreChrome } from "@/lib/storefront/chrome";

export default async function StoreLayout({ children }: { children: React.ReactNode }) {
  const chrome = await getStoreChrome();

  return (
    <>
      <SkipLink />
      <AnnouncementBar items={chrome.announcements} />
      <SiteHeader chrome={chrome} />
      <main id="main-content" tabIndex={-1} className="flex flex-1 flex-col outline-none">
        {children}
      </main>
      <SiteFooter chrome={chrome} />
      <WishlistHydrator />
      <ScrollTriggerSync />
      {chrome.previewing ? <PreviewBar /> : null}
    </>
  );
}
