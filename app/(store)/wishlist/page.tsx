import type { Metadata } from "next";

import { Container } from "@/components/shared/container";
import { WishlistView } from "@/components/wishlist/wishlist-view";

export const metadata: Metadata = {
  title: "Wishlist",
  robots: { index: false, follow: true },
};

export default function WishlistPage() {
  return (
    <>
      <header className="border-b border-border">
        <Container className="py-12 sm:py-16">
          <p className="eyebrow mb-3 text-muted-foreground">Saved on this device</p>
          <h1 className="display text-[clamp(3.5rem,12vw,9rem)] tracking-tightest">Wishlist</h1>
        </Container>
      </header>
      <Container className="py-10 sm:py-14">
        <WishlistView />
      </Container>
    </>
  );
}
