"use client";

import { AnimatePresence, m } from "motion/react";
import { SlidersHorizontal, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useEffect, useRef, useState } from "react";

import { DRAWER_TRANSITION, SCRIM_TRANSITION } from "@/components/animations/easing";
import { useCatalog } from "@/components/catalog/catalog-context";
import { FilterControls } from "@/components/catalog/filter-controls";
import { Button } from "@/components/ui/button";
import { countCatalogResultsAction } from "@/lib/actions/catalog";
import {
  countActiveFilters,
  EMPTY_FILTERS,
  serializeCatalogQuery,
  type CatalogFilters,
} from "@/lib/catalog/query";
import { pluralize } from "@/lib/format/text";

/**
 * Filters for screens below xl: a bottom sheet on phones, a side panel on
 * tablets. Changes are drafted locally; "Show N products" displays a live
 * server-side count and applies everything at once.
 */
export function FilterSheet() {
  const { query, facets, currency, hiddenGroups, scope, defaultSort, apply, total } = useCatalog();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<CatalogFilters>(query.filters);
  // The count is shown only for the draft it was computed for, never a stale one.
  const [counted, setCounted] = useState<{ filters: CatalogFilters; count: number | null }>({
    filters: query.filters,
    count: total,
  });
  const count = counted.filters === draft ? counted.count : null;
  const [sideways, setSideways] = useState(false);
  const request = useRef(0);
  const active = countActiveFilters(query.filters);

  const onOpenChange = (next: boolean) => {
    if (next) {
      setDraft(query.filters);
      setCounted({ filters: query.filters, count: total });
      setSideways(window.matchMedia("(min-width: 768px)").matches);
    }
    setOpen(next);
  };

  // Live result count for the draft (debounced; stale responses ignored).
  useEffect(() => {
    if (!open) return;
    const id = ++request.current;
    const timer = window.setTimeout(async () => {
      const search = serializeCatalogQuery(
        { ...query, filters: draft, page: 1 },
        { defaultSort },
      ).toString();
      const result = await countCatalogResultsAction({ scope, search, defaultSort });
      if (id === request.current) setCounted({ filters: draft, count: result });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [draft, open, query, scope, defaultSort]);

  const motionProps = sideways
    ? { initial: { x: "100%" }, animate: { x: 0 }, exit: { x: "100%" } }
    : { initial: { y: "100%" }, animate: { y: 0 }, exit: { y: "100%" } };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Trigger asChild>
        <Button variant="outline" className="xl:hidden">
          <SlidersHorizontal data-icon="inline-start" aria-hidden="true" />
          Filter
          {active > 0 ? (
            <span className="ml-1 grid size-5 place-items-center rounded-full bg-highlight text-[0.75rem] text-highlight-foreground">
              {active}
            </span>
          ) : null}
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
            <Dialog.Content asChild forceMount aria-describedby={undefined}>
              <m.div
                {...motionProps}
                transition={DRAWER_TRANSITION}
                className="fixed inset-x-0 bottom-0 z-50 flex h-[92dvh] flex-col bg-background pb-[env(safe-area-inset-bottom)] shadow-2xl outline-none md:inset-y-0 md:right-0 md:left-auto md:h-dvh md:w-[26rem] md:pt-[env(safe-area-inset-top)]"
              >
                <div
                  className="mx-auto mt-2 h-1 w-10 rounded-full bg-border md:hidden"
                  aria-hidden="true"
                />
                <header className="flex h-14 shrink-0 items-center justify-between border-b border-border px-5">
                  <Dialog.Title className="eyebrow">Filter</Dialog.Title>
                  <Dialog.Close asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-11"
                      aria-label="Close filters"
                    >
                      <X aria-hidden="true" className="size-5" />
                    </Button>
                  </Dialog.Close>
                </header>
                <div className="flex-1 overflow-y-auto overscroll-contain px-5">
                  <FilterControls
                    filters={draft}
                    onChange={setDraft}
                    facets={facets}
                    currency={currency}
                    hidden={hiddenGroups}
                  />
                </div>
                <footer className="grid shrink-0 grid-cols-[auto_1fr] gap-3 border-t border-border p-4">
                  <Button
                    variant="outline"
                    size="lg"
                    onClick={() => setDraft(EMPTY_FILTERS)}
                    disabled={countActiveFilters(draft) === 0}
                  >
                    Clear all
                  </Button>
                  <Button
                    size="lg"
                    onClick={() => {
                      apply({ ...query, filters: draft, page: 1 });
                      setOpen(false);
                    }}
                  >
                    <span aria-live="polite">
                      {count === null ? "Show products" : `Show ${pluralize(count, "product")}`}
                    </span>
                  </Button>
                </footer>
              </m.div>
            </Dialog.Content>
          </Dialog.Portal>
        ) : null}
      </AnimatePresence>
    </Dialog.Root>
  );
}
