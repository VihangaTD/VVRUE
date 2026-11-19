"use client";

import { AnimatePresence, m } from "motion/react";
import { ArrowRight, Clock, Loader2, Search, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { Dialog } from "radix-ui";
import { Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";

import { EASE_OUT_EXPO, SCRIM_TRANSITION } from "@/components/animations/easing";
import { MediaImage } from "@/components/shared/media-image";
import { Button } from "@/components/ui/button";
import { formatPrice } from "@/lib/format/currency";
import type { SearchSuggestions } from "@/lib/storefront/catalog-search";
import { useUIStore } from "@/lib/stores/ui-store";
import { cn } from "@/lib/utils";

// Storage key kept from before the VVRUE rebrand, so shoppers keep their recent searches.
const RECENT_KEY = "vv-recent-searches";
const MAX_RECENT = 5;

function readRecent(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === "string").slice(0, MAX_RECENT)
      : [];
  } catch {
    return [];
  }
}

function saveRecent(term: string) {
  try {
    const next = [
      term,
      ...readRecent().filter((item) => item.toLowerCase() !== term.toLowerCase()),
    ].slice(0, MAX_RECENT);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Storage unavailable (private mode): recent searches are a convenience only.
  }
}

type Option =
  | { kind: "term"; id: string; label: string; href: string; recent?: boolean }
  | { kind: "link"; id: string; label: string; href: string; detail: string }
  | {
      kind: "product";
      id: string;
      label: string;
      href: string;
      product: SearchSuggestions["products"][number];
    }
  | { kind: "all"; id: string; label: string; href: string };

/** Header triggers. The overlay itself is mounted once (see <SearchOverlay />). */
export function SearchButton({ variant }: { variant: "icon" | "label" }) {
  const setOpen = useUIStore((state) => state.setSearchOpen);
  return variant === "icon" ? (
    <Button
      variant="ghost"
      size="icon"
      className="size-11"
      aria-label="Search"
      aria-haspopup="dialog"
      onClick={() => setOpen(true)}
    >
      <Search aria-hidden="true" className="size-5" />
    </Button>
  ) : (
    <Button
      variant="ghost"
      className="h-11 gap-2 px-3"
      aria-haspopup="dialog"
      onClick={() => setOpen(true)}
    >
      <Search aria-hidden="true" className="size-4" />
      Search
      <kbd className="ml-1 hidden border border-border px-1.5 font-mono text-[0.75rem] text-muted-foreground xl:inline">
        /
      </kbd>
    </Button>
  );
}

/**
 * Search overlay: full screen on phones, a top sheet on larger screens.
 * Implements the ARIA combobox pattern (input + listbox with
 * aria-activedescendant), debounces requests to /api/search/suggest, and
 * aborts stale ones. Enter submits to the server-rendered /search page.
 */
export function SearchOverlay() {
  // The pathname is request data on routes with params unknown at build time;
  // the overlay starts closed, so nothing is needed until it streams in.
  return (
    <Suspense fallback={null}>
      <SearchOverlayWithPathname />
    </Suspense>
  );
}

function SearchOverlayWithPathname() {
  return <SearchOverlayPanel pathname={usePathname()} />;
}

function SearchOverlayPanel({ pathname }: { pathname: string }) {
  const router = useRouter();
  const open = useUIStore((state) => state.searchOpen);
  const setOpen = useUIStore((state) => state.setSearchOpen);
  const [query, setQuery] = useState("");
  const [data, setData] = useState<SearchSuggestions | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [active, setActive] = useState(-1);
  const [recent, setRecent] = useState<string[]>([]);
  const [lastPathname, setLastPathname] = useState(pathname);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  // Close after navigation (state adjusted during render).
  if (pathname !== lastPathname) {
    setLastPathname(pathname);
    if (open) setOpen(false);
  }

  // "/" or Ctrl/Cmd+K opens search unless the user is typing somewhere.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target?.closest("input, textarea, select, [contenteditable=true]");
      if (
        (event.key === "/" && !typing) ||
        // `key` is missing on the synthetic keydown Chrome fires when it autofills a form.
        ((event.metaKey || event.ctrlKey) && event.key?.toLowerCase() === "k")
      ) {
        event.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);

  // Debounced, abortable suggestions.
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = window.setTimeout(
      async () => {
        setLoading(true);
        setError(false);
        try {
          const response = await fetch(
            `/api/search/suggest?q=${encodeURIComponent(query.trim())}`,
            {
              signal: controller.signal,
            },
          );
          if (!response.ok) throw new Error(String(response.status));
          setData((await response.json()) as SearchSuggestions);
          setActive(-1);
        } catch (cause) {
          if (!controller.signal.aborted) {
            console.error(cause);
            setError(true);
          }
        } finally {
          if (!controller.signal.aborted) setLoading(false);
        }
      },
      query ? 180 : 0,
    );
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, query]);

  const submit = useCallback(
    (term: string) => {
      const value = term.trim();
      if (!value) return;
      saveRecent(value);
      setOpen(false);
      router.push(`/search?q=${encodeURIComponent(value)}`);
    },
    [router, setOpen],
  );

  const options = useMemo<Option[]>(() => {
    const trimmed = query.trim();
    const terms: Option[] = trimmed
      ? (data?.terms ?? []).map((term) => ({
          kind: "term",
          id: `term-${term}`,
          label: term,
          href: `/search?q=${encodeURIComponent(term)}`,
        }))
      : [
          ...recent.map((term) => ({
            kind: "term" as const,
            id: `recent-${term}`,
            label: term,
            href: `/search?q=${encodeURIComponent(term)}`,
            recent: true,
          })),
          ...(data?.terms ?? [])
            .filter((term) => !recent.includes(term))
            .map((term) => ({
              kind: "term" as const,
              id: `term-${term}`,
              label: term,
              href: `/search?q=${encodeURIComponent(term)}`,
            })),
        ];
    return [
      ...terms,
      ...(data?.links ?? []).map((link) => ({
        kind: "link" as const,
        id: `link-${link.href}`,
        label: link.label,
        href: link.href,
        detail: link.kind === "category" ? "Category" : "Collection",
      })),
      ...(data?.products ?? []).map((product) => ({
        kind: "product" as const,
        id: `product-${product.id}`,
        label: product.name,
        href: `/products/${product.slug}`,
        product,
      })),
      ...(trimmed
        ? [
            {
              kind: "all" as const,
              id: "all",
              label: `See all results for “${trimmed}”`,
              href: `/search?q=${encodeURIComponent(trimmed)}`,
            },
          ]
        : []),
    ];
  }, [data, query, recent]);

  const choose = (option: Option) => {
    if (option.kind === "term" || option.kind === "all") {
      submit(option.kind === "term" ? option.label : query);
      return;
    }
    if (query.trim()) saveRecent(query.trim());
    setOpen(false);
    router.push(option.href);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => (options.length ? (index + 1) % options.length : -1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => (options.length ? (index - 1 + options.length) % options.length : -1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const option = options[active];
      if (option) choose(option);
      else submit(query);
    }
  };

  const activeId = options[active] ? `${listId}-${options[active].id}` : undefined;
  const termOptions = options.filter((option) => option.kind === "term");
  const linkOptions = options.filter((option) => option.kind === "link");
  const productOptions = options.filter((option) => option.kind === "product");
  const allOption = options.find((option) => option.kind === "all");

  const optionProps = (option: Option) => {
    const index = options.indexOf(option);
    return {
      id: `${listId}-${option.id}`,
      role: "option" as const,
      "aria-selected": index === active,
      onMouseEnter: () => setActive(index),
      onMouseDown: (event: React.MouseEvent) => event.preventDefault(),
      onClick: () => choose(option),
    };
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (next) setRecent(readRecent());
        setOpen(next);
      }}
    >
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
              onOpenAutoFocus={(event) => {
                event.preventDefault();
                inputRef.current?.focus();
              }}
            >
              <m.div
                className="fixed inset-0 z-50 flex flex-col bg-background pt-[env(safe-area-inset-top)] outline-none md:inset-x-0 md:top-0 md:bottom-auto md:max-h-[85dvh] md:shadow-2xl"
                initial={{ y: "-4%", opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: "-4%", opacity: 0 }}
                transition={{ duration: 0.28, ease: EASE_OUT_EXPO }}
              >
                <Dialog.Title className="sr-only">Search products</Dialog.Title>
                <div className="border-b border-border">
                  <form
                    role="search"
                    className="mx-auto flex h-16 max-w-[90rem] items-center gap-3 px-4 sm:px-6 lg:h-20 lg:px-10"
                    onSubmit={(event) => {
                      event.preventDefault();
                      submit(query);
                    }}
                  >
                    {loading ? (
                      <Loader2
                        aria-hidden="true"
                        className="size-5 shrink-0 animate-spin text-muted-foreground"
                      />
                    ) : (
                      <Search
                        aria-hidden="true"
                        className="size-5 shrink-0 text-muted-foreground"
                      />
                    )}
                    <input
                      ref={inputRef}
                      type="search"
                      role="combobox"
                      aria-expanded={options.length > 0}
                      aria-controls={listId}
                      aria-autocomplete="list"
                      aria-activedescendant={activeId}
                      aria-label="Search products"
                      enterKeyHint="search"
                      autoComplete="off"
                      spellCheck={false}
                      value={query}
                      maxLength={100}
                      onChange={(event) => setQuery(event.target.value)}
                      onKeyDown={onKeyDown}
                      placeholder="Search tees, hoodies, washes…"
                      className="display h-full min-w-0 flex-1 bg-transparent text-3xl placeholder:text-muted-foreground/50 focus:outline-none sm:text-4xl lg:text-5xl [&::-webkit-search-cancel-button]:hidden"
                    />
                    {query ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setQuery("")}
                        className="eyebrow"
                      >
                        Clear
                      </Button>
                    ) : null}
                    <Dialog.Close asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-11 shrink-0"
                        aria-label="Close search"
                      >
                        <X aria-hidden="true" className="size-5" />
                      </Button>
                    </Dialog.Close>
                  </form>
                </div>

                <div className="flex-1 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]">
                  <div
                    id={listId}
                    role="listbox"
                    aria-label="Search suggestions"
                    className="mx-auto grid max-w-[90rem] gap-10 px-4 py-6 sm:px-6 md:grid-cols-[16rem_1fr] lg:px-10 lg:py-8"
                  >
                    <div className="space-y-8">
                      {termOptions.length > 0 ? (
                        <div
                          role="group"
                          aria-label={query.trim() ? "Suggestions" : "Recent and popular"}
                        >
                          <p className="eyebrow mb-3 text-muted-foreground">
                            {query.trim() ? "Suggestions" : "Recent & popular"}
                          </p>
                          <ul className="space-y-0.5">
                            {termOptions.map((option) => (
                              <li
                                key={option.id}
                                {...optionProps(option)}
                                className={cn(
                                  "flex min-h-10 cursor-pointer items-center gap-3 px-2 text-sm aria-selected:bg-muted",
                                )}
                              >
                                {option.kind === "term" && option.recent ? (
                                  <Clock
                                    aria-hidden="true"
                                    className="size-3.5 text-muted-foreground"
                                  />
                                ) : (
                                  <Search
                                    aria-hidden="true"
                                    className="size-3.5 text-muted-foreground"
                                  />
                                )}
                                {option.label}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                      {linkOptions.length > 0 ? (
                        <div role="group" aria-label="Categories and collections">
                          <p className="eyebrow mb-3 text-muted-foreground">Shop</p>
                          <ul className="space-y-0.5">
                            {linkOptions.map((option) => (
                              <li
                                key={option.id}
                                {...optionProps(option)}
                                className="flex min-h-10 cursor-pointer items-center justify-between gap-3 px-2 text-sm aria-selected:bg-muted"
                              >
                                <span>{option.label}</span>
                                <span className="eyebrow text-muted-foreground">
                                  {option.kind === "link" ? option.detail : null}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                    </div>

                    <div role="group" aria-label="Products">
                      <p className="eyebrow mb-3 text-muted-foreground">
                        {query.trim() ? "Products" : "Best sellers"}
                      </p>
                      {error ? (
                        <p className="text-sm text-destructive">
                          Suggestions are unavailable right now. Press Enter to search.
                        </p>
                      ) : productOptions.length === 0 && !loading && query.trim() ? (
                        <p className="text-sm text-muted-foreground">
                          No products match “{query.trim()}”. Try a broader word.
                        </p>
                      ) : (
                        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
                          {productOptions.map((option) =>
                            option.kind === "product" ? (
                              <li
                                key={option.id}
                                {...optionProps(option)}
                                className="group/sugg cursor-pointer outline-offset-2 aria-selected:outline-2 aria-selected:outline-ring"
                              >
                                <div className="relative aspect-[4/5] overflow-hidden bg-muted">
                                  {option.product.imageUrl ? (
                                    <MediaImage
                                      src={option.product.imageUrl}
                                      alt=""
                                      fill
                                      sizes="(min-width: 1024px) 12vw, (min-width: 640px) 25vw, 45vw"
                                      className="object-cover transition-transform duration-300 group-hover/sugg:scale-[1.03]"
                                    />
                                  ) : null}
                                </div>
                                <p className="mt-2 truncate text-sm font-medium">{option.label}</p>
                                <p className="font-mono text-xs">
                                  {option.product.compareAtPrice ? (
                                    <>
                                      <span className="text-highlight">
                                        {formatPrice(option.product.price, option.product.currency)}
                                      </span>{" "}
                                      <s className="text-muted-foreground">
                                        {formatPrice(
                                          option.product.compareAtPrice,
                                          option.product.currency,
                                        )}
                                      </s>
                                    </>
                                  ) : (
                                    formatPrice(option.product.price, option.product.currency)
                                  )}
                                </p>
                              </li>
                            ) : null,
                          )}
                        </ul>
                      )}
                      {allOption ? (
                        <div
                          {...optionProps(allOption)}
                          className="eyebrow mt-6 flex h-12 cursor-pointer items-center justify-center gap-2 border border-foreground transition-colors hover:bg-foreground hover:text-background aria-selected:bg-foreground aria-selected:text-background"
                        >
                          {allOption.label}
                          <ArrowRight aria-hidden="true" className="size-3.5" />
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>
              </m.div>
            </Dialog.Content>
          </Dialog.Portal>
        ) : null}
      </AnimatePresence>
    </Dialog.Root>
  );
}
