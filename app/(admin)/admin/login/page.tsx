import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { LoginForm } from "@/components/admin/login-form";
import { BrandLogo } from "@/components/shared/logo";
import { BRAND } from "@/lib/brand";
import { Skeleton } from "@/components/ui/skeleton";
import { getAdminSession } from "@/lib/auth/guards";
import { safeAdminNext } from "@/lib/auth/redirect";

export const metadata: Metadata = { title: "Sign in" };

const NOTICES: Record<string, string> = {
  signedOut: "You've been signed out.",
};

async function LoginGate({
  searchParams,
}: {
  searchParams: PageProps<"/admin/login">["searchParams"];
}) {
  const params = await searchParams;
  const next = safeAdminNext(typeof params.next === "string" ? params.next : undefined);
  // A valid session goes straight in; a stale or revoked one sees the form.
  if (await getAdminSession()) redirect(next);
  const notice = params.signedOut ? (NOTICES.signedOut ?? null) : null;
  return <LoginForm next={next} notice={notice} />;
}

function FormSkeleton() {
  return (
    <div className="w-full max-w-sm space-y-6" aria-busy="true" aria-label="Loading sign-in">
      <Skeleton className="h-16 w-48" />
      <Skeleton className="h-12" />
      <Skeleton className="h-12" />
      <Skeleton className="h-12" />
    </div>
  );
}

export default function AdminLoginPage({ searchParams }: PageProps<"/admin/login">) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      {/* Brand panel (desktop) */}
      <aside className="dark relative hidden overflow-hidden bg-ink text-foreground lg:flex lg:flex-col lg:justify-between lg:p-12">
        <BrandLogo
          onDark
          className="h-8 self-start text-foreground"
          title={`${BRAND.name} Admin`}
        />
        <div className="space-y-6">
          <p className="display animate-in text-[clamp(4rem,8vw,8rem)] leading-[0.85] duration-700 fade-in slide-in-from-bottom-2">
            Back
            <br />
            office.
          </p>
          <p className="max-w-xs text-sm text-muted-foreground">
            Products, orders, customers, and promotions for the {BRAND.name} store.
          </p>
        </div>
        <p className="eyebrow text-muted-foreground">Vintage streetwear · Admin</p>
        {/* Oversized watermark, decorative only */}
        <BrandLogo
          onDark
          className="pointer-events-none absolute -right-16 -bottom-10 h-[14rem] text-foreground/[0.04]"
          title=""
        />
      </aside>

      {/* Form panel */}
      <div className="flex flex-col bg-background px-6 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-10">
        <div className="flex h-12 items-center justify-between">
          <BrandLogo className="h-6 lg:invisible" title={`${BRAND.name} Admin`} />
          <Link
            href="/"
            className="eyebrow inline-flex min-h-11 items-center text-muted-foreground hover:text-foreground"
          >
            ← Store
          </Link>
        </div>
        <main id="main-content" className="flex flex-1 items-center justify-center py-10">
          <Suspense fallback={<FormSkeleton />}>
            <LoginGate searchParams={searchParams} />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
