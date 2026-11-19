import type { Metadata } from "next";
import { Suspense } from "react";

import { BRAND } from "@/lib/brand";
import { NewsletterTokenForm } from "@/components/home/newsletter-token-form";
import { Container } from "@/components/shared/container";
import { unsubscribeNewsletterAction } from "@/lib/actions/newsletter";

export const metadata: Metadata = {
  title: "Unsubscribe",
  robots: { index: false, follow: false },
};

async function TokenForm({
  searchParams,
}: {
  searchParams: PageProps<"/newsletter/unsubscribe">["searchParams"];
}) {
  const { token } = await searchParams;
  return (
    <NewsletterTokenForm
      token={typeof token === "string" ? token : ""}
      mode="unsubscribe"
      action={unsubscribeNewsletterAction}
    />
  );
}

export default function UnsubscribePage({ searchParams }: PageProps<"/newsletter/unsubscribe">) {
  return (
    <Container size="narrow" className="space-y-8 py-20 sm:py-28">
      <p className="eyebrow text-muted-foreground">{BRAND.name} dispatch</p>
      <h1 className="display text-[clamp(3rem,10vw,6rem)]">Unsubscribe</h1>
      <p className="max-w-md text-muted-foreground">
        Stop receiving {BRAND.name} emails. You can always sign up again later.
      </p>
      <Suspense fallback={<div className="h-12" />}>
        <TokenForm searchParams={searchParams} />
      </Suspense>
    </Container>
  );
}
