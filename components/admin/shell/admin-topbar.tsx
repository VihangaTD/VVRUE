"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment } from "react";

import { AccountMenu, type AdminAccount } from "@/components/admin/shell/account-menu";
import { AdminSearch } from "@/components/admin/shell/admin-search";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { adminBreadcrumbs } from "@/lib/admin-nav";

export function AdminTopbar({ account }: { account: AdminAccount }) {
  const pathname = usePathname();
  const crumbs = adminBreadcrumbs(pathname);

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b border-border bg-background/95 px-3 backdrop-blur-md sm:px-4">
      <SidebarTrigger className="size-9" aria-label="Toggle navigation" />
      <Separator orientation="vertical" className="mx-1 h-5" />
      <Breadcrumb className="min-w-0 flex-1">
        <BreadcrumbList className="flex-nowrap">
          {crumbs.map((crumb, index) => (
            <Fragment key={`${crumb.title}-${index}`}>
              {index > 0 ? <BreadcrumbSeparator className="hidden sm:block" /> : null}
              <BreadcrumbItem
                className={index < crumbs.length - 1 ? "hidden sm:inline-flex" : "min-w-0"}
              >
                {crumb.href ? (
                  <BreadcrumbLink asChild>
                    <Link href={crumb.href}>{crumb.title}</Link>
                  </BreadcrumbLink>
                ) : (
                  <BreadcrumbPage className="truncate text-sm font-medium">
                    {crumb.title}
                  </BreadcrumbPage>
                )}
              </BreadcrumbItem>
            </Fragment>
          ))}
        </BreadcrumbList>
      </Breadcrumb>
      <AdminSearch />
      <AccountMenu account={account} />
    </header>
  );
}
