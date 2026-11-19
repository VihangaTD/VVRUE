import { Plus, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { AdminPageHeader } from "@/components/admin/page-header";
import { AdminPagination } from "@/components/admin/pagination";
import { ProductTable } from "@/components/admin/products/product-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requireAdmin, requireAdminPage } from "@/lib/auth/guards";
import {
  getProductEditorOptions,
  listAdminProducts,
  type AdminProductFilters,
} from "@/lib/services/admin-products";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Products" };

const STATUS_TABS = [
  { value: "", label: "Active" },
  { value: "PUBLISHED", label: "Published" },
  { value: "DRAFT", label: "Drafts" },
  { value: "ARCHIVED", label: "Archived" },
] as const;

async function load(filters: AdminProductFilters) {
  await requireAdmin();
  const [list, options] = await Promise.all([
    listAdminProducts(filters),
    getProductEditorOptions(),
  ]);
  return { list, options };
}

export default async function ProductsPage({ searchParams }: PageProps<"/admin/products">) {
  await requireAdminPage();
  const params = await searchParams;
  const text = (key: string) =>
    typeof params[key] === "string" ? (params[key] as string).slice(0, 100) : "";
  const status =
    (["PUBLISHED", "DRAFT", "ARCHIVED"] as const).find((value) => value === text("status")) ?? "";
  const stock = (["low", "out"] as const).find((value) => value === text("stock")) ?? "";
  const sort =
    (["updated", "name", "price", "created"] as const).find((value) => value === text("sort")) ??
    "updated";
  const filters: AdminProductFilters = {
    q: text("q"),
    status,
    categoryId: text("category"),
    collectionId: text("collection"),
    stock,
    sort,
    page: Math.max(1, Number(text("page")) || 1),
    pageSize: 25,
  };
  const { list, options } = await load(filters);
  const tabHref = (value: string) => {
    const next = new URLSearchParams();
    for (const [key, val] of Object.entries(params))
      if (typeof val === "string" && key !== "status" && key !== "page") next.set(key, val);
    if (value) next.set("status", value);
    const query = next.toString();
    return query ? `/admin/products?${query}` : "/admin/products";
  };
  const counts = list.statusCounts;
  const countFor = (value: string) =>
    value === ""
      ? (counts.DRAFT ?? 0) + (counts.PUBLISHED ?? 0)
      : (counts[value as keyof typeof counts] ?? 0);

  return (
    <div className="space-y-4">
      <AdminPageHeader
        title="Products"
        description="Create, edit, publish, and archive products. Archived products keep their order history."
        actions={
          <Button asChild>
            <Link href="/admin/products/new">
              <Plus aria-hidden="true" data-icon="inline-start" /> New product
            </Link>
          </Button>
        }
      />
      <nav
        aria-label="Product status"
        className="flex gap-1 overflow-x-auto border-b border-border"
      >
        {STATUS_TABS.map((tab) => (
          <Link
            key={tab.value}
            href={tabHref(tab.value)}
            aria-current={status === tab.value ? "page" : undefined}
            className={cn(
              "-mb-px inline-flex h-10 shrink-0 items-center gap-1.5 border-b-2 px-3 text-sm",
              status === tab.value
                ? "border-foreground font-medium"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
            <span className="font-mono text-xs text-muted-foreground">{countFor(tab.value)}</span>
          </Link>
        ))}
      </nav>
      <form
        method="get"
        role="search"
        className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_10rem_10rem_9rem_9rem_auto]"
      >
        {status ? <input type="hidden" name="status" value={status} /> : null}
        <label htmlFor="product-q" className="sr-only">
          Search products
        </label>
        <Input
          id="product-q"
          name="q"
          defaultValue={filters.q}
          placeholder="Name, slug, tag, or SKU"
          className="bg-card sm:col-span-2 lg:col-span-1"
        />
        <label htmlFor="product-category" className="sr-only">
          Category
        </label>
        <select
          id="product-category"
          name="category"
          defaultValue={filters.categoryId}
          className="h-10 border border-input bg-card px-2 text-sm"
        >
          <option value="">All categories</option>
          {options.categories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </select>
        <label htmlFor="product-collection" className="sr-only">
          Collection
        </label>
        <select
          id="product-collection"
          name="collection"
          defaultValue={filters.collectionId}
          className="h-10 border border-input bg-card px-2 text-sm"
        >
          <option value="">All collections</option>
          {options.collections.map((collection) => (
            <option key={collection.id} value={collection.id}>
              {collection.name}
            </option>
          ))}
        </select>
        <label htmlFor="product-stock" className="sr-only">
          Stock
        </label>
        <select
          id="product-stock"
          name="stock"
          defaultValue={stock}
          className="h-10 border border-input bg-card px-2 text-sm"
        >
          <option value="">Any stock</option>
          <option value="low">Low stock</option>
          <option value="out">Sold out</option>
        </select>
        <label htmlFor="product-sort" className="sr-only">
          Sort
        </label>
        <select
          id="product-sort"
          name="sort"
          defaultValue={sort}
          className="h-10 border border-input bg-card px-2 text-sm"
        >
          <option value="updated">Recently updated</option>
          <option value="created">Newest</option>
          <option value="name">Name A–Z</option>
          <option value="price">Price low–high</option>
        </select>
        <Button type="submit" variant="outline" className="h-10">
          <Search aria-hidden="true" data-icon="inline-start" /> Filter
        </Button>
      </form>
      <ProductTable
        rows={list.rows}
        filtered={Boolean(
          filters.q || status || filters.categoryId || filters.collectionId || stock,
        )}
      />
      <AdminPagination
        page={list.page}
        pageCount={list.pageCount}
        total={list.total}
        pageSize={list.pageSize}
        pathname="/admin/products"
        searchParams={params}
      />
    </div>
  );
}
