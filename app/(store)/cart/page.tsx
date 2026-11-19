import type { Metadata } from "next";

import { CartPage } from "@/components/cart/cart-page";
import { Container } from "@/components/shared/container";

export const metadata: Metadata = {
  title: "Bag",
  robots: { index: false, follow: true },
  alternates: { canonical: "/cart" },
};

export default function BagPage() {
  return (
    <Container className="py-8 sm:py-12">
      <h1 className="display mb-8 text-[clamp(3rem,8vw,5.5rem)]">Your bag</h1>
      <CartPage />
    </Container>
  );
}
