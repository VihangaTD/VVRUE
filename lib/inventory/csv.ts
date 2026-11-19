/**
 * Minimal RFC 4180 CSV reader/writer for inventory import/export.
 * Handles quoted fields, escaped quotes, CRLF/LF, and a UTF-8 BOM.
 */

export function parseCsv(text: string): string[][] {
  const input = text.replace(/^﻿/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let index = 0;

  while (index < input.length) {
    const char = input[index];
    if (quoted) {
      if (char === '"') {
        if (input[index + 1] === '"') {
          field += '"';
          index += 2;
          continue;
        }
        quoted = false;
        index += 1;
        continue;
      }
      field += char;
      index += 1;
      continue;
    }
    if (char === '"' && field === "") {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      if (char === "\r" && input[index + 1] === "\n") index += 1;
    } else {
      field += char;
    }
    index += 1;
  }
  if (quoted) throw new Error("Unclosed quote in CSV");
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  // Drop blank lines.
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ""));
}

/**
 * Spreadsheet apps execute cells starting with = + - @ (and tab/CR) as
 * formulas; prefix them so exported data can't run code when opened.
 */
function neutralize(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

export function toCsv(
  rows: ReadonlyArray<ReadonlyArray<string | number | null | undefined>>,
): string {
  return (
    rows
      .map((row) =>
        row
          .map((cell) => {
            const value = cell === null || cell === undefined ? "" : String(cell);
            const safe = typeof cell === "number" ? value : neutralize(value);
            return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
          })
          .join(","),
      )
      .join("\r\n") + "\r\n"
  );
}

export const INVENTORY_EXPORT_HEADERS = [
  "sku",
  "product",
  "color",
  "size",
  "product_status",
  "variant_active",
  "stock",
  "reserved",
  "available",
  "low_stock_threshold",
] as const;
