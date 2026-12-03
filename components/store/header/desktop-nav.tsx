"use client";

import { ArrowRight, ChevronDown } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { NavigationMenu } from "radix-ui";
import { Suspense, useState } from "react";

import { MediaImage } from "@/components/shared/media-image";
import type { ChromeCollection, ChromeNavItem } from "@/lib/storefront/chrome";
import { cn } from "@/lib/utils";

const itemClass =
  "eyebrow relative inline-flex h-11 items-center gap-1 px-1 text-foreground transition-colors hover:text-highlight data-active:text-highlight data-[state=open]:text-highlight after:absolute after:inset-x-1 after:bottom-2 after:h-px after:origin-left after:scale-x-0 after:bg-current after:transition-transform after:duration-300 hover:after:scale-x-100 data-[state=open]:after:scale-x-100 data-active:after:scale-x-100 outline-none focus-visible:ring-2 focus-visible:ring-ring";

function isActive(pathname: string, href: string) {
  const path = href.split("?")[0] ?? href;
  return pathname === path || (path !== "/" && pathname.startsWith(`${path}/`));
}

/** Staggered CSS entrance for mega-panel contents (`backwards`: no layout cost). */
const riseClass = "motion-safe:animate-rise";
const riseDelay = (index: number) => ({ animationDelay: `${60 + index * 45}ms` });

function CollectionTile({
  collection,
  onNavigate,
}: {
  collection: ChromeCollection;
  onNavigate: () => void;
}) {
  return (
    <NavigationMenu.Link asChild>
      <Link
        href={`/collections/${collection.slug}`}
        onClick={onNavigate}
        className="group/tile relative block overflow-hidden bg-ink outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div className="aspect-[16/10]">
          {collection.image ? (
            <MediaImage
              src={collection.image.url}
              alt=""
              width={collection.image.width}
              height={collection.image.height}
              sizes="(min-width: 1440px) 30vw, 35vw"
              className="size-full object-cover opacity-90 transition-transform duration-700 ease-out-expo motion-safe:group-hover/tile:scale-[1.04]"
            />
          ) : null}
        </div>
        <div className="dark absolute inset-x-0 bottom-0 flex items-end justify-between gap-4 bg-gradient-to-t from-ink/85 to-transparent p-4 text-foreground">
          <span className="display text-2xl">{collection.name}</span>
          <ArrowRight
            aria-hidden="true"
            className="size-4 shrink-0 transition-transform duration-200 group-hover/tile:translate-x-1"
          />
        </div>
      </Link>
    </NavigationMenu.Link>
  );
}

/**
 * Desktop navigation. Items with children open a full-width mega panel with
 * their links plus featured collection tiles. Built on Radix NavigationMenu
 * for hover intent, keyboard/arrow navigation, and correct ARIA.
 */
type DesktopNavProps = { items: ChromeNavItem[]; collections: ChromeCollection[] };

export function DesktopNav(props: DesktopNavProps) {
  // On routes with params unknown at build time the pathname is request data:
  // prerender the menu without an active item and stream the real one in.
  return (
    <Suspense fallback={<DesktopNavMenu {...props} pathname="" />}>
      <DesktopNavWithPathname {...props} />
    </Suspense>
  );
}

function DesktopNavWithPathname(props: DesktopNavProps) {
  return <DesktopNavMenu {...props} pathname={usePathname()} />;
}

function DesktopNavMenu({ items, collections, pathname }: DesktopNavProps & { pathname: string }) {
  const [value, setValue] = useState("");
  const [lastPathname, setLastPathname] = useState(pathname);
  const close = () => setValue("");

  // Close the panel after client-side navigation (state adjusted during render).
  if (pathname !== lastPathname) {
    setLastPathname(pathname);
    setValue("");
  }

  return (
    <NavigationMenu.Root
      value={value}
      onValueChange={setValue}
      delayDuration={120}
      skipDelayDuration={300}
      className="static hidden lg:block"
      aria-label="Main"
    >
      <NavigationMenu.List className="flex items-center justify-center gap-7 xl:gap-9">
        {items.map((item) =>
          item.children.length > 0 ? (
            <NavigationMenu.Item key={item.label} value={item.label}>
              <NavigationMenu.Trigger
                className={cn(itemClass, "group/trigger")}
                data-active={isActive(pathname, item.href) || undefined}
              >
                {item.label}
                <ChevronDown
                  aria-hidden="true"
                  className="size-3 transition-transform duration-200 group-data-[state=open]/trigger:rotate-180"
                />
              </NavigationMenu.Trigger>
              <NavigationMenu.Content className="duration-200 data-[motion=from-end]:animate-in data-[motion=from-end]:fade-in data-[motion=from-end]:slide-in-from-right-6 data-[motion=from-start]:animate-in data-[motion=from-start]:fade-in data-[motion=from-start]:slide-in-from-left-6 data-[motion=to-end]:animate-out data-[motion=to-end]:fade-out data-[motion=to-end]:slide-out-to-right-6 data-[motion=to-start]:animate-out data-[motion=to-start]:fade-out data-[motion=to-start]:slide-out-to-left-6">
                <div className="mx-auto grid max-w-[90rem] grid-cols-[minmax(14rem,1fr)_minmax(0,2.4fr)] gap-12 px-10 py-10">
                  <div className="flex flex-col gap-6">
                    <p className="eyebrow text-muted-foreground">{item.label}</p>
                    <ul className="space-y-1">
                      {item.children.map((child, childIndex) => (
                        <li
                          key={child.href + child.label}
                          className={riseClass}
                          style={riseDelay(childIndex)}
                        >
                          <NavigationMenu.Link asChild active={isActive(pathname, child.href)}>
                            <Link
                              href={child.href}
                              onClick={close}
                              className="display block py-0.5 text-3xl transition-colors hover:text-highlight focus-visible:text-highlight focus-visible:outline-none data-active:text-highlight"
                            >
                              {child.label}
                            </Link>
                          </NavigationMenu.Link>
                        </li>
                      ))}
                    </ul>
                    <NavigationMenu.Link asChild>
                      <Link
                        href={item.href}
                        onClick={close}
                        className="eyebrow mt-auto inline-flex items-center gap-2 text-foreground transition-colors hover:text-highlight"
                      >
                        View all {item.label.toLowerCase()}
                        <ArrowRight aria-hidden="true" className="size-3.5" />
                      </Link>
                    </NavigationMenu.Link>
                  </div>
                  {collections.length > 0 ? (
                    <ul
                      className={cn(
                        "grid gap-4",
                        collections.length === 1 && "max-w-xl grid-cols-1",
                        collections.length === 2 && "grid-cols-2",
                        collections.length >= 3 && "grid-cols-2 xl:grid-cols-3",
                      )}
                    >
                      {collections.map((collection, index) => (
                        <li
                          key={collection.slug}
                          className={cn(riseClass, index === 2 && "hidden xl:block")}
                          style={riseDelay(item.children.length + index)}
                        >
                          <CollectionTile collection={collection} onNavigate={close} />
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </NavigationMenu.Content>
            </NavigationMenu.Item>
          ) : (
            <NavigationMenu.Item key={item.label}>
              <NavigationMenu.Link asChild active={isActive(pathname, item.href)}>
                <Link
                  href={item.href}
                  className={itemClass}
                  {...(item.external ? { target: "_blank", rel: "noreferrer" } : {})}
                >
                  {item.label}
                </Link>
              </NavigationMenu.Link>
            </NavigationMenu.Item>
          ),
        )}
      </NavigationMenu.List>

      <div className="absolute inset-x-0 top-full">
        <NavigationMenu.Viewport className="relative h-(--radix-navigation-menu-viewport-height) w-full origin-top overflow-hidden border-b border-border bg-background shadow-[0_24px_48px_-24px_rgb(24_24_23/0.25)] transition-[height] duration-300 ease-out-expo data-[state=closed]:animate-out data-[state=closed]:duration-150 data-[state=closed]:fade-out data-[state=open]:animate-in data-[state=open]:duration-200 data-[state=open]:fade-in data-[state=open]:slide-in-from-top-1" />
      </div>
    </NavigationMenu.Root>
  );
}
