"use client";

import { Heart } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { useWishlist, useWishlistHydrated } from "@/lib/stores/wishlist-store";

export function HeaderWishlist({ className }: { className?: string }) {
  const hydrated = useWishlistHydrated();
  const count = useWishlist((state) => (hydrated ? state.ids.length : 0));
  return (
    <Button asChild variant="ghost" size="icon" className={className}>
      <Link
        href="/wishlist"
        aria-label={count > 0 ? `Wishlist, ${count} saved` : "Wishlist"}
        className="relative"
      >
        <Heart aria-hidden="true" className="size-5" />
        {count > 0 ? (
          <span className="absolute top-1.5 right-1.5 grid size-4 place-items-center rounded-full bg-highlight font-mono text-[0.6875rem] text-highlight-foreground">
            {count > 9 ? "9+" : count}
          </span>
        ) : null}
      </Link>
    </Button>
  );
}
