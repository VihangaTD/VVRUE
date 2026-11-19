/**
 * SKU helpers for the product editor. SKUs are suggestions the admin can
 * edit; uniqueness is enforced by the database.
 *
 *   Oversized Vintage T-Shirt, Black, M  ->  VV-OVT-BLK-M
 */
import { BRAND } from "@/lib/brand";

const VOWELS = /[AEIOU]/g;

/** Short code for a word: consonants, keeping the first letter (Black -> BLK, Cream -> CRM). */
function wordCode(word: string, length: number): string {
  const letters = word.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!letters) return "";
  const first = letters[0] ?? "";
  const consonants = first + letters.slice(1).replace(VOWELS, "");
  const source = consonants.length >= length ? consonants : letters;
  if (source.length <= length) return source;
  // Keep the start and the end ("BLCK" -> "BL" + "K").
  return source.slice(0, length - 1) + source.slice(-1);
}

/** Colour code: BLK, CRM; multi-word colours prefix the initials (Washed Black -> WBLK). */
export function colorCode(color: string): string {
  const words = color
    .trim()
    .split(/[\s/-]+/)
    .filter(Boolean);
  if (words.length === 0) return "X";
  const last = words[words.length - 1] ?? "";
  const initials = words
    .slice(0, -1)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");
  return `${initials}${wordCode(last, 3)}`.slice(0, 5);
}

/** Default prefix from the product name: BRAND.skuPrefix ("VV") + "-" + up to three initials. */
export function skuPrefixFromName(name: string): string {
  const initials = name
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0])
    .join("")
    .slice(0, 3);
  return `${BRAND.skuPrefix}-${initials || "ITEM"}`;
}

export function sanitizeSku(value: string): string {
  return value
    .toUpperCase()
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^A-Z0-9._-]/g, "")
    .slice(0, 48);
}

export function buildSku(prefix: string, color: string, size: string): string {
  return sanitizeSku(`${prefix}-${colorCode(color)}-${size}`);
}

export const STANDARD_SIZES = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL"] as const;
