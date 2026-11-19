"use client";

import type { FieldPath } from "react-hook-form";

import type { ProductInput } from "@/lib/validations/product";

export * from "@/components/admin/form/fields";

export type ProductField = FieldPath<ProductInput>;
