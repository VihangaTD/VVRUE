import { cacheLife } from "next/cache";
import Link from "next/link";

import { RevealScope } from "@/components/animations/gsap/reveal-scope";
import { SplitText } from "@/components/animations/gsap/split-text";
import { Container } from "@/components/shared/container";
import { StoreLogo } from "@/components/shared/logo";
import type { ChromeNavItem, StoreChrome } from "@/lib/storefront/chrome";
import type { PaymentMethod } from "@/lib/validations/settings";

const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  visa: "Visa",
  mastercard: "Mastercard",
  amex: "Amex",
  "apple-pay": "Apple Pay",
  "google-pay": "Google Pay",
  paypal: "PayPal",
};

async function getCopyrightYear() {
  "use cache";
  cacheLife("days");
  return new Date().getFullYear();
}

function FooterColumn({ title, links }: { title: string; links: ChromeNavItem[] }) {
  if (links.length === 0) return null;
  return (
    <nav aria-label={title}>
      <h2 className="eyebrow mb-4 text-muted-foreground">{title}</h2>
      <ul className="space-y-1">
        {links.map((link) => (
          <li key={link.href + link.label}>
            <Link
              href={link.href}
              className="inline-block py-1.5 text-base leading-snug text-foreground/90 underline-offset-4 transition-colors hover:text-highlight hover:underline"
              {...(link.external ? { target: "_blank", rel: "noreferrer" } : {})}
            >
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export async function SiteFooter({ chrome }: { chrome: StoreChrome }) {
  const year = await getCopyrightYear();

  return (
    <RevealScope
      as="footer"
      className="dark mt-auto border-t border-border pb-[env(safe-area-inset-bottom)]"
    >
      {/* Two link columns side by side from the smallest phones up. */}
      <Container
        data-reveal="stagger"
        className="grid grid-cols-2 gap-x-6 gap-y-10 py-14 sm:gap-12 sm:py-16 lg:grid-cols-[1.6fr_1fr_1fr_1fr_1fr] lg:py-20"
      >
        <div className="col-span-2 space-y-5 lg:col-span-1">
          <StoreLogo logo={chrome.logo} className="h-9" title={chrome.storeName} onDark />
          <p className="max-w-xs font-serif text-2xl leading-tight text-foreground/90 italic">
            {chrome.footerCopy.tagline}
          </p>
        </div>
        <FooterColumn title="Shop" links={chrome.footer.shop} />
        <FooterColumn title="Help" links={chrome.footer.help} />
        <FooterColumn title="Company" links={chrome.footer.company} />
        <FooterColumn title="Follow" links={chrome.footer.social} />
      </Container>

      {chrome.footerCopy.showPaymentMethods && chrome.acceptedPayments.length > 0 ? (
        <Container className="border-t border-border py-6">
          <h2 className="sr-only">Accepted payment methods</h2>
          <ul className="flex flex-wrap gap-2" aria-label="Accepted payment methods">
            {chrome.acceptedPayments.map((method) => (
              <li
                key={method}
                className="eyebrow border border-border px-2.5 py-1.5 text-[0.75rem] text-muted-foreground"
              >
                {PAYMENT_LABELS[method]}
              </li>
            ))}
          </ul>
        </Container>
      ) : null}

      {/* Oversized sign-off wordmark: decorative, clipped to the page width.
          Letters rise out of their masks on scroll (GSAP); the type fades
          toward the baseline like a worn print. */}
      <div aria-hidden="true" className="overflow-hidden border-t border-border">
        <p
          data-reveal="split"
          className="display [mask-image:linear-gradient(to_bottom,black_35%,transparent_105%)] pt-[0.06em] text-center text-[22vw] leading-[0.82] tracking-tightest text-foreground/[0.11] select-none lg:text-[19vw]"
        >
          <SplitText text={chrome.storeName} by="chars" maskClassName="pb-0" />
        </p>
      </div>

      <Container className="flex flex-col gap-2 border-t border-border py-6 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <p>
          © {year} {chrome.legalName}. All rights reserved.
          {chrome.demoMode ? " Demo store — no orders are fulfilled." : ""}
        </p>
        {chrome.footerCopy.bottomLine ? (
          <p className="eyebrow">{chrome.footerCopy.bottomLine}</p>
        ) : null}
      </Container>
    </RevealScope>
  );
}
