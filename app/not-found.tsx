import Link from "next/link";

import { BrandLogo } from "@/components/shared/logo";
import { BRAND } from "@/lib/brand";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main
      id="main-content"
      className="flex min-h-dvh flex-col items-center justify-center gap-6 px-6 py-20 text-center"
    >
      <Link href="/" aria-label={`${BRAND.name} home`}>
        <BrandLogo className="h-7" title="" />
      </Link>
      <p className="eyebrow text-highlight">Error 404</p>
      <h1 className="display text-[clamp(4rem,14vw,10rem)]">Lost in the archive</h1>
      <p className="max-w-md text-sm text-muted-foreground">
        The page you&apos;re after has been moved, sold out, or never existed.
      </p>
      <Button asChild>
        <Link href="/">Back to home</Link>
      </Button>
    </main>
  );
}
