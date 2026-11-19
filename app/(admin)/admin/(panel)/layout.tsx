import { cookies } from "next/headers";
import { Suspense } from "react";

import { AppSidebar } from "@/components/admin/shell/app-sidebar";
import { AdminTopbar } from "@/components/admin/shell/admin-topbar";
import { SkipLink } from "@/components/shared/skip-link";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { TooltipProvider } from "@/components/ui/tooltip";
import { requireAdminPage } from "@/lib/auth/guards";

function ShellSkeleton() {
  return (
    <div className="flex min-h-dvh" aria-busy="true" aria-label="Loading admin">
      <div className="dark hidden w-64 shrink-0 bg-sidebar md:block" />
      <div className="flex-1">
        <div className="h-14 border-b border-border" />
        <div className="space-y-4 p-4 sm:p-6">
          <Skeleton className="h-9 w-56" />
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="h-28" />
            ))}
          </div>
          <Skeleton className="h-72" />
        </div>
      </div>
    </div>
  );
}

/**
 * Authorizes before rendering any admin chrome or content. Pages and data
 * loaders authorize again themselves: layouts don't re-run on every
 * navigation and render in parallel with pages.
 */
async function AdminShell({ children }: { children: React.ReactNode }) {
  const { user } = await requireAdminPage();
  // The sidebar remembers collapsed/expanded in a cookie; read it to avoid a flash.
  const sidebarOpen = (await cookies()).get("sidebar_state")?.value !== "false";

  return (
    <TooltipProvider delayDuration={300}>
      <SidebarProvider defaultOpen={sidebarOpen}>
        <SkipLink href="#admin-content" />
        <AppSidebar />
        <SidebarInset className="min-w-0">
          <AdminTopbar account={{ email: user.email, name: user.name, role: user.role }} />
          <main id="admin-content" tabIndex={-1} className="min-w-0 flex-1 p-4 outline-none sm:p-6">
            {children}
          </main>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}

export default function AdminPanelLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <AdminShell>{children}</AdminShell>
    </Suspense>
  );
}
