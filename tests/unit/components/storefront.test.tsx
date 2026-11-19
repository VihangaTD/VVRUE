import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { TextReveal } from "@/components/animations/text-reveal";
import { ProductCard } from "@/components/store/product-card";
import type { ProductCard as ProductCardData } from "@/lib/services/catalog";

function product(overrides: Partial<ProductCardData> = {}): ProductCardData {
  return {
    id: "p1",
    name: "Archive Box Tee",
    slug: "archive-box-tee",
    shortDescription: "Heavyweight tee",
    currency: "USD",
    fit: "OVERSIZED",
    isFeatured: false,
    isNewArrival: false,
    isBestSeller: false,
    publishedAt: new Date("2026-10-01T00:00:00Z"),
    category: { name: "T-Shirts", slug: "t-shirts" },
    images: [
      {
        id: "i1",
        type: "FRONT",
        color: "Washed Black",
        alt: "Archive Box Tee front",
        position: 0,
        mediaAsset: { url: "/demo/front.svg", width: 800, height: 1000, provider: "LOCAL" },
      },
      {
        id: "i2",
        type: "BACK",
        color: "Washed Black",
        alt: "Archive Box Tee back",
        position: 1,
        mediaAsset: { url: "/demo/back.svg", width: 800, height: 1000, provider: "LOCAL" },
      },
    ],
    priceMin: 4800,
    priceMax: 4800,
    compareAtPrice: null,
    isOnSale: false,
    isSoldOut: false,
    colors: [
      { name: "Washed Black", hex: "#2B2A28" },
      { name: "Bone", hex: "#E6DCC8" },
    ],
    sizes: ["S", "M", "L"],
    ...overrides,
  };
}

describe("<TextReveal />", () => {
  it("exposes the full sentence to assistive tech once", () => {
    render(<TextReveal text="Built to fade well" as="h2" trigger="mount" />);
    expect(
      screen.getByRole("heading", { level: 2, name: "Built to fade well" }),
    ).toBeInTheDocument();
  });
});

describe("<ProductCard />", () => {
  it("links to the product with front and hover images and colour swatches", () => {
    render(<ProductCard product={product()} />);
    expect(screen.getByRole("link")).toHaveAttribute("href", "/products/archive-box-tee");
    expect(screen.getByAltText("Archive Box Tee front")).toBeInTheDocument();
    expect(screen.getByText("$48.00")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Available colours" })).toBeInTheDocument();
  });

  it("shows sale pricing and a discount badge", () => {
    render(
      <ProductCard
        product={product({ priceMin: 5200, priceMax: 5200, compareAtPrice: 6500, isOnSale: true })}
      />,
    );
    expect(screen.getByText("−20%")).toBeInTheDocument();
    expect(screen.getByText("$65.00").tagName).toBe("S");
  });

  it("prioritises the sold-out badge and shows price ranges", () => {
    render(
      <ProductCard
        product={product({ isSoldOut: true, isNewArrival: true, priceMin: 3800, priceMax: 4200 })}
      />,
    );
    expect(screen.getByText("Sold out")).toBeInTheDocument();
    expect(screen.queryByText("New")).not.toBeInTheDocument();
    expect(screen.getByText("From $38.00")).toBeInTheDocument();
  });
});
