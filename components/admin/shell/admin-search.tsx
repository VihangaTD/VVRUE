"use client";

import { Image as ImageIcon, Package, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { adminSearchAction } from "@/lib/actions/admin-search";
import { adminNavGroups } from "@/lib/admin-nav";

type Results = Awaited<ReturnType<typeof adminSearchAction>>;
type Hits = Extract<Results, { ok: true }>["data"];

/** ⌘K / Ctrl+K palette: jump to any admin section, product, or media file. */
export function AdminSearch() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<{ query: string; data: Hits } | null>(null);
  const sequence = useRef(0);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // `key` is missing on the synthetic keydown Chrome fires when it autofills a form.
      if (event.key?.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setOpen((value) => !value);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) return;
    const current = ++sequence.current;
    const timer = window.setTimeout(() => {
      void adminSearchAction({ q: term }).then((result) => {
        if (current === sequence.current && result.ok) setHits({ query: term, data: result.data });
      });
    }, 200);
    return () => window.clearTimeout(timer);
  }, [query]);

  const go = (href: string) => {
    setOpen(false);
    setQuery("");
    router.push(href);
  };
  const results = hits && hits.query === query.trim() ? hits.data : null;
  const term = query.trim().toLowerCase();
  const navGroups = adminNavGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) =>
        term ? `${item.title} ${item.keywords ?? ""}`.toLowerCase().includes(term) : true,
      ),
    }))
    .filter((group) => group.items.length > 0);
  const nothing = navGroups.length === 0 && !results?.products.length && !results?.media.length;

  return (
    <>
      <Button
        variant="outline"
        onClick={() => setOpen(true)}
        className="h-9 w-9 justify-start gap-2 px-0 text-muted-foreground sm:w-56 sm:px-3 md:w-72"
        aria-label="Search admin"
      >
        <Search aria-hidden="true" className="mx-auto size-4 sm:mx-0" />
        <span className="hidden min-w-0 flex-1 truncate text-left text-xs tracking-normal normal-case sm:inline">
          Search products, media, pages…
        </span>
        <kbd className="hidden shrink-0 rounded border border-border px-1.5 font-mono text-[0.75rem] md:inline">
          ⌘K
        </kbd>
      </Button>
      <CommandDialog
        open={open}
        onOpenChange={setOpen}
        title="Search admin"
        description="Jump to a page, product, or file"
      >
        {/* Server results are already matched (e.g. by SKU), so filtering is done here. */}
        <Command shouldFilter={false}>
          <CommandInput
            placeholder="Search products, media, pages…"
            value={query}
            onValueChange={setQuery}
          />
          <CommandList>
            {nothing ? <CommandEmpty>No matches.</CommandEmpty> : null}
            {results?.products.length ? (
              <CommandGroup heading="Products">
                {results.products.map((item) => (
                  <CommandItem
                    key={item.id}
                    value={`product ${item.label} ${item.id}`}
                    onSelect={() => go(item.href)}
                  >
                    <Package aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                    <span className="ml-auto text-xs text-muted-foreground">{item.detail}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null}
            {results?.media.length ? (
              <CommandGroup heading="Media">
                {results.media.map((item) => (
                  <CommandItem
                    key={item.id}
                    value={`media ${item.label} ${item.id}`}
                    onSelect={() => go(item.href)}
                  >
                    <ImageIcon aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                    <span className="ml-auto truncate text-xs text-muted-foreground">
                      {item.detail}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null}
            {navGroups.map((group) => (
              <CommandGroup key={group.label} heading={group.label}>
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <CommandItem
                      key={item.href}
                      value={`${item.title} ${item.keywords ?? ""}`}
                      onSelect={() => go(item.href)}
                    >
                      <Icon aria-hidden="true" />
                      {item.title}
                      {item.ready ? null : (
                        <span className="ml-auto text-xs text-muted-foreground">Soon</span>
                      )}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  );
}
