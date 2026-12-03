"use client";

import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { BrandLogo } from "@/components/shared/logo";
import { BRAND } from "@/lib/brand";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { adminNavGroups } from "@/lib/admin-nav";

/**
 * Admin navigation. Collapses to icons on desktop (state remembered in a
 * cookie, Ctrl/⌘+B toggles) and becomes a sliding drawer on phones.
 */
export function AppSidebar() {
  const pathname = usePathname();
  const { isMobile, setOpenMobile } = useSidebar();
  const close = () => {
    if (isMobile) setOpenMobile(false);
  };

  return (
    <Sidebar collapsible="icon" className="dark">
      <SidebarHeader className="h-14 justify-center border-b border-sidebar-border">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild size="lg" tooltip="Dashboard" className="h-10">
              <Link href="/admin/dashboard" onClick={close}>
                {/* `!` because the menu button sizes every svg inside it to 16×16.
                    Shrinks to fit the collapsed (icon-only) rail. */}
                <span className="flex shrink-0 items-center">
                  <BrandLogo
                    variant="mark"
                    onDark
                    className="h-5! w-auto! text-sidebar-foreground group-data-[collapsible=icon]:h-3!"
                    title={`${BRAND.name} Admin`}
                  />
                </span>
                <span className="eyebrow text-sidebar-foreground/70">Admin</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        {adminNavGroups.map((group) => (
          <SidebarGroup key={group.label} className="py-1.5">
            <SidebarGroupLabel className="font-mono text-[0.75rem] tracking-label text-sidebar-foreground/60 uppercase">
              {group.label}
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => {
                  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                  const Icon = item.icon;
                  return (
                    <SidebarMenuItem key={item.href}>
                      <SidebarMenuButton
                        asChild
                        isActive={active}
                        tooltip={item.ready ? item.title : `${item.title} (coming soon)`}
                        className="relative h-9 text-sm transition-[width,height,padding,background-color,color] duration-150 before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:scale-y-0 before:bg-highlight before:transition-transform before:duration-200 data-active:before:scale-y-100"
                      >
                        <Link
                          href={item.href}
                          onClick={close}
                          aria-current={active ? "page" : undefined}
                        >
                          <Icon aria-hidden="true" strokeWidth={1.75} />
                          <span>{item.title}</span>
                        </Link>
                      </SidebarMenuButton>
                      {item.ready ? null : (
                        <SidebarMenuBadge className="eyebrow text-[0.6875rem] text-sidebar-foreground/45">
                          Soon
                        </SidebarMenuBadge>
                      )}
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter className="border-t border-sidebar-border">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip="View storefront" className="h-9 text-sm">
              <Link href="/" target="_blank" rel="noopener">
                <ExternalLink aria-hidden="true" strokeWidth={1.75} />
                <span>View storefront</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
