export const REASON_LABEL = {
  INITIAL_STOCK: "Initial stock",
  RESTOCK: "Restock",
  SALE: "Sale",
  RETURN: "Return",
  CANCELLATION: "Cancellation",
  DAMAGE: "Damage / loss",
  CORRECTION: "Correction",
} as const;

export type AdjustmentReason = keyof typeof REASON_LABEL;
