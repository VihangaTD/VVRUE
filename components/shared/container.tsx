import { cn } from "@/lib/utils";

type ContainerProps<T extends React.ElementType = "div"> = {
  as?: T;
  /** `wide` for edge-to-edge editorial grids, `narrow` for reading width. */
  size?: "default" | "wide" | "narrow";
} & Omit<React.ComponentPropsWithoutRef<T>, "as">;

const sizes = {
  default: "max-w-[90rem]",
  wide: "max-w-[120rem]",
  narrow: "max-w-3xl",
} as const;

/** Horizontal page gutter + max width. */
export function Container<T extends React.ElementType = "div">({
  as,
  size = "default",
  className,
  ...props
}: ContainerProps<T>) {
  const Component: React.ElementType = as ?? "div";
  return (
    <Component
      className={cn("mx-auto w-full px-4 sm:px-6 lg:px-10", sizes[size], className)}
      {...props}
    />
  );
}
