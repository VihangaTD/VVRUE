import type { Metadata } from "next";
import { Suspense } from "react";

import { BRAND } from "@/lib/brand";
import { NewsletterTokenForm } from "@/components/home/newsletter-token-form";
import { Container } from "@/components/shared/container";
import { confirmNewsletterAction } from "@/lib/actions/newsletter";

export const metadata: Metadata = {
  title: "Confirm your subscription",
  robots: { index: false, follow: false },
};

async function TokenForm({
  searchParams,
}: {
  searchParams: PageProps<"/newsletter/confirm">["searchParams"];
}) {
  const { token } = await searchParams;
  return (
    <NewsletterTokenForm
      token={typeof token === "string" ? token : ""}
      mode="confirm"
      action={confirmNewsletterAction}
    />
  );
}

export default function ConfirmSubscriptionPage({
  searchParams,
}: PageProps<"/newsletter/confirm">) {
  return (
    <Container size="narrow" className="space-y-8 py-20 sm:py-28">
      <p className="eyebrow text-muted-foreground">{BRAND.name} dispatch</p>
      <h1 className="display text-[clamp(3rem,10vw,6rem)]">One last step</h1>
      <p className="max-w-md text-muted-foreground">
        Confirm that you&apos;d like drop alerts and restocks from {BRAND.name}.
      </p>
      <Suspense fallback={<div className="h-12" />}>
        <TokenForm searchParams={searchParams} />
      </Suspense>
    </Container>
  );
}
