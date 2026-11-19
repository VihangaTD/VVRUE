import { render, screen } from "@testing-library/react";
import { Package } from "lucide-react";
import { describe, expect, it } from "vitest";

import { EmptyState } from "@/components/shared/empty-state";
import { Price } from "@/components/shared/price";
import { StatusBadge } from "@/components/shared/status-badge";

describe("<Price />", () => {
  it("renders a regular price", () => {
    render(<Price amount={4500} currency="USD" />);
    expect(screen.getByText("$45.00")).toBeInTheDocument();
    expect(screen.queryByText(/original price/i)).not.toBeInTheDocument();
  });

  it("renders sale pricing with accessible labels", () => {
    const { container } = render(<Price amount={6000} compareAtAmount={8000} currency="USD" />);
    expect(container).toHaveTextContent("Sale price $60.00");
    expect(container).toHaveTextContent("Original price $80.00");
    expect(screen.getByText("−25%")).toBeInTheDocument();
  });
});

describe("<StatusBadge />", () => {
  it("shows a text label, not colour alone", () => {
    render(<StatusBadge kind="fulfillment" status="SHIPPED" />);
    expect(screen.getByText("Shipped")).toHaveAttribute(
      "title",
      "Handed to the carrier and on its way.",
    );
  });
});

describe("<EmptyState />", () => {
  it("renders title, description, and action", () => {
    render(
      <EmptyState
        title="Your bag is empty"
        description="Add something heavy."
        icon={Package}
        action={<button type="button">Shop</button>}
      />,
    );
    expect(screen.getByRole("heading", { name: "Your bag is empty" })).toBeInTheDocument();
    expect(screen.getByText("Add something heavy.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Shop" })).toBeInTheDocument();
  });
});
