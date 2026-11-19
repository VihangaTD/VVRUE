import type { Appearance, CssFontSource } from "@stripe/stripe-js";

/**
 * Stripe Appearance API theme for the Payment Element, matching the VVRUE
 * palette (Washed Black, Vintage Cream, Burnt Rust, Dusty Taupe) and type.
 * Stripe renders the fields in its own iframe, so this is the only way to
 * style them; card data never touches our page.
 */
export const VV_STRIPE_FONTS: CssFontSource[] = [
  { cssSrc: "https://fonts.googleapis.com/css2?family=Archivo:wght@400;500;600&display=swap" },
  { cssSrc: "https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@500&display=swap" },
];

export const VV_STRIPE_APPEARANCE: Appearance = {
  theme: "flat",
  labels: "above",
  variables: {
    colorPrimary: "#181817",
    colorBackground: "#F4EFE6",
    colorText: "#181817",
    colorTextSecondary: "#55584A",
    colorTextPlaceholder: "#8A8473",
    colorDanger: "#A44C32",
    colorSuccess: "#777B63",
    fontFamily: "Archivo, system-ui, sans-serif",
    fontSizeBase: "16px",
    fontWeightNormal: "400",
    fontWeightMedium: "500",
    borderRadius: "0px",
    spacingUnit: "4px",
    gridRowSpacing: "16px",
    focusBoxShadow: "0 0 0 2px rgba(24, 24, 23, 0.35)",
    focusOutline: "none",
  },
  rules: {
    ".Input": {
      border: "1px solid #B6AA98",
      backgroundColor: "#F4EFE6",
      boxShadow: "none",
      padding: "12px",
    },
    ".Input:focus": { border: "1px solid #181817" },
    ".Input--invalid": { border: "1px solid #A44C32", color: "#181817" },
    ".Label": {
      fontFamily: "'JetBrains Mono', ui-monospace, monospace",
      fontSize: "11px",
      fontWeight: "500",
      letterSpacing: "0.14em",
      textTransform: "uppercase",
      color: "#55584A",
    },
    ".Tab, .AccordionItem": {
      border: "1px solid #B6AA98",
      backgroundColor: "#F4EFE6",
      boxShadow: "none",
    },
    ".Tab--selected, .Tab--selected:hover, .AccordionItem--selected": {
      border: "1px solid #181817",
      backgroundColor: "#EDE5D6",
      color: "#181817",
    },
    ".Tab:focus, .AccordionItem:focus-visible": { boxShadow: "0 0 0 2px rgba(24, 24, 23, 0.35)" },
    ".Error": { color: "#A44C32", fontSize: "13px" },
    ".Block": { backgroundColor: "#F4EFE6", border: "1px solid #B6AA98", boxShadow: "none" },
  },
};
