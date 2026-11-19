"use client";

import { AnimatePresence, m } from "motion/react";
import { ArrowLeft, ArrowRight, ChevronRight, Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Dialog } from "radix-ui";
import { Suspense, useRef, useState } from "react";

import { DRAWER_TRANSITION, EASE_OUT_EXPO, SCRIM_TRANSITION } from "@/components/animations/easing";
import { BrandLogo } from "@/components/shared/logo";
import { BRAND } from "@/lib/brand";
import { MediaImage } from "@/components/shared/media-image";
import { Button } from "@/components/ui/button";
import type { ChromeCollection, ChromeNavItem } from "@/lib/storefront/chrome";

const panelTransition = { duration: 0.26, ease: EASE_OUT_EXPO };

const rowClass =
  "display flex w-full items-center justify-between gap-4 py-2.5 text-left text-[2.5rem] leading-none transition-colors hover:text-highlight focus-visible:text-highlight focus-visible:outline-none aria-[current=page]:text-highlight";

/**
 * Near-full-height navigation drawer for < lg screens. Items with children
 * drill into an animated sub-panel; the hidden level is `inert` so keyboard
 * and screen-reader focus stay on the visible one. Focus is trapped by the
 * dialog and restored to the menu button on close.
 */
type MobileNavProps = {
  items: ChromeNavItem[];
  secondary: ChromeNavItem[];
  collections: ChromeCollection[];
};

export function MobileNav(props: MobileNavProps) {
  // The pathname is request data on routes with params unknown at build time.
  return (
    <Suspense fallback={<MobileNavMenu {...props} pathname="" />}>
      <MobileNavWithPathname {...props} />
    </Suspense>
  );
}

function MobileNavWithPathname(props: MobileNavProps) {
  return <MobileNavMenu {...props} pathname={usePathname()} />;
}

function MobileNavMenu({
  items,
  secondary,
  collections,
  pathname,
}: MobileNavProps & { pathname: string }) {
  const [open, setOpen] = useState(false);
  const [activeLabel, setActiveLabel] = useState<string | null>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);

  const active = items.find((item) => item.label === activeLabel) ?? null;

  const [lastPathname, setLastPathname] = useState(pathname);

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) setActiveLabel(null);
  };

  // Close after client-side navigation (state adjusted during render).
  if (pathname !== lastPathname) {
    setLastPathname(pathname);
    handleOpenChange(false);
  }

  // Focus follows the drill-down: into the sub-panel, then back to its opener.
  const openPanel = (label: string, opener: HTMLButtonElement) => {
    openerRef.current = opener;
    setActiveLabel(label);
    requestAnimationFrame(() => backRef.current?.focus());
  };
  const closePanel = () => {
    setActiveLabel(null);
    requestAnimationFrame(() => openerRef.current?.focus());
  };

  const isCurrent = (href: string) =>
    pathname === (href.split("?")[0] ?? href) ? "page" : undefined;

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Dialog.Trigger asChild>
        <Button variant="ghost" size="icon" className="size-11 lg:hidden" aria-label="Open menu">
          <Menu aria-hidden="true" className="size-5" />
        </Button>
      </Dialog.Trigger>

      <AnimatePresence>
        {open ? (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild forceMount>
              <m.div
                className="fixed inset-0 z-50 bg-ink/45"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={SCRIM_TRANSITION}
              />
            </Dialog.Overlay>
            <Dialog.Content
              asChild
              forceMount
              aria-describedby={undefined}
              onEscapeKeyDown={(event) => {
                // Escape steps back out of a sub-panel before closing the drawer.
                if (active) {
                  event.preventDefault();
                  closePanel();
                }
              }}
            >
              <m.div
                className="fixed inset-y-0 left-0 z-50 flex w-[min(100%,26rem)] flex-col overflow-hidden bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] shadow-2xl outline-none"
                initial={{ x: "-100%" }}
                animate={{ x: 0 }}
                exit={{ x: "-100%" }}
                transition={DRAWER_TRANSITION}
              >
                <div className="flex h-14 shrink-0 items-center justify-between border-b border-border px-4">
                  <Dialog.Title className="sr-only">Menu</Dialog.Title>
                  <BrandLogo className="h-5" title={BRAND.name} />
                  <Dialog.Close asChild>
                    <Button variant="ghost" size="icon" className="size-11" aria-label="Close menu">
                      <X aria-hidden="true" className="size-5" />
                    </Button>
                  </Dialog.Close>
                </div>

                <div className="relative flex-1 overflow-hidden">
                  {/* Level 1 */}
                  <nav
                    aria-label="Mobile"
                    // `inert` blocks focus and input; aria-hidden also takes the
                    // covered level out of the accessibility tree for every tool.
                    inert={active ? true : undefined}
                    aria-hidden={active ? true : undefined}
                    className="absolute inset-0 overflow-y-auto overscroll-contain px-5 py-6"
                  >
                    <ul>
                      {items.map((item, index) => (
                        <m.li
                          key={item.label}
                          initial={{ opacity: 0, x: -12 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{
                            duration: 0.28,
                            delay: 0.06 + index * 0.03,
                            ease: EASE_OUT_EXPO,
                          }}
                        >
                          {item.children.length > 0 ? (
                            <button
                              type="button"
                              className={rowClass}
                              aria-haspopup="true"
                              aria-expanded={activeLabel === item.label}
                              onClick={(event) => openPanel(item.label, event.currentTarget)}
                            >
                              {item.label}
                              <ChevronRight aria-hidden="true" className="size-6 shrink-0" />
                            </button>
                          ) : (
                            <Link
                              href={item.href}
                              className={rowClass}
                              aria-current={isCurrent(item.href)}
                              onClick={() => handleOpenChange(false)}
                            >
                              {item.label}
                            </Link>
                          )}
                        </m.li>
                      ))}
                    </ul>

                    {collections.length > 0 ? (
                      <m.ul
                        aria-label="Featured collections"
                        className="mt-8 grid grid-cols-2 gap-2"
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{
                          duration: 0.4,
                          delay: 0.1 + items.length * 0.03,
                          ease: EASE_OUT_EXPO,
                        }}
                      >
                        {collections.slice(0, 2).map((collection) => (
                          <li key={collection.slug}>
                            <Link
                              href={`/collections/${collection.slug}`}
                              onClick={() => handleOpenChange(false)}
                              className="dark group/tile relative block aspect-[4/5] overflow-hidden bg-background"
                            >
                              {collection.image ? (
                                <MediaImage
                                  src={collection.image.url}
                                  alt=""
                                  fill
                                  sizes="13rem"
                                  className="object-cover opacity-90 transition-transform duration-700 ease-out-expo group-active/tile:scale-[1.03]"
                                />
                              ) : null}
                              <span className="display absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink/85 to-transparent px-3 pt-10 pb-3 text-xl leading-none text-foreground">
                                {collection.name}
                              </span>
                            </Link>
                          </li>
                        ))}
                      </m.ul>
                    ) : null}

                    {secondary.length > 0 ? (
                      <ul className="mt-8 grid grid-cols-2 gap-x-4 border-t border-border pt-5">
                        {secondary.map((item) => (
                          <li key={item.href}>
                            <Link
                              href={item.href}
                              onClick={() => handleOpenChange(false)}
                              className="eyebrow flex min-h-11 items-center text-muted-foreground transition-colors hover:text-foreground"
                            >
                              {item.label}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </nav>

                  {/* Level 2 */}
                  <AnimatePresence>
                    {active ? (
                      <m.div
                        key={active.label}
                        className="absolute inset-0 overflow-y-auto overscroll-contain bg-background px-5 py-4"
                        initial={{ x: "100%" }}
                        animate={{ x: 0 }}
                        exit={{ x: "100%" }}
                        transition={panelTransition}
                      >
                        <button
                          ref={backRef}
                          type="button"
                          onClick={closePanel}
                          className="eyebrow -ml-1 inline-flex h-11 items-center gap-2 px-1 text-muted-foreground transition-colors hover:text-foreground"
                        >
                          <ArrowLeft aria-hidden="true" className="size-4" />
                          Back
                        </button>
                        <p className="eyebrow mt-4 mb-2 text-highlight">{active.label}</p>
                        <ul aria-label={active.label}>
                          {active.children.map((child) => (
                            <li key={child.href + child.label}>
                              <Link
                                href={child.href}
                                className={rowClass}
                                aria-current={isCurrent(child.href)}
                                onClick={() => handleOpenChange(false)}
                              >
                                {child.label}
                              </Link>
                            </li>
                          ))}
                        </ul>
                        <Link
                          href={active.href}
                          onClick={() => handleOpenChange(false)}
                          className="eyebrow mt-6 inline-flex h-11 items-center gap-2 transition-colors hover:text-highlight"
                        >
                          View all {active.label.toLowerCase()}
                          <ArrowRight aria-hidden="true" className="size-3.5" />
                        </Link>

                        {collections[0] ? (
                          <Link
                            href={`/collections/${collections[0].slug}`}
                            onClick={() => handleOpenChange(false)}
                            className="dark group/tile relative mt-8 block overflow-hidden bg-background"
                          >
                            {collections[0].image ? (
                              <MediaImage
                                src={collections[0].image.url}
                                alt=""
                                width={collections[0].image.width}
                                height={collections[0].image.height}
                                sizes="26rem"
                                className="aspect-[16/10] w-full object-cover opacity-90"
                              />
                            ) : null}
                            <span className="display absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink/85 to-transparent px-4 pt-8 pb-3 text-2xl text-foreground">
                              {collections[0].name}
                            </span>
                          </Link>
                        ) : null}
                      </m.div>
                    ) : null}
                  </AnimatePresence>
                </div>
              </m.div>
            </Dialog.Content>
          </Dialog.Portal>
        ) : null}
      </AnimatePresence>
    </Dialog.Root>
  );
}
