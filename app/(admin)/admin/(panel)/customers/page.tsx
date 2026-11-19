import type { Metadata } from "next";

import { ModulePending } from "@/components/admin/module-pending";
import { requireAdminPage } from "@/lib/auth/guards";

export const metadata: Metadata = { title: "Customers" };

export default async function CustomersPage() {
  await requireAdminPage();
  return (
    <ModulePending
      title="Customers"
      description="People who have ordered from the store."
      planned={[
        "Customer list with order counts and lifetime value",
        "Customer detail with orders and marketing consent",
      ]}
    />
  );
}
