import { Construction } from "lucide-react";
import Link from "next/link";

import { AdminPageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";

/**
 * Honest placeholder for sections whose management screens are built in a
 * later stage. No sample rows or invented numbers.
 */
export function ModulePending({
  title,
  description,
  planned,
}: {
  title: string;
  description: string;
  planned: readonly string[];
}) {
  return (
    <div className="space-y-4">
      <AdminPageHeader title={title} description={description} />
      <section className="max-w-2xl border border-dashed border-border bg-card p-6">
        <div className="flex items-start gap-3">
          <Construction
            aria-hidden="true"
            className="mt-0.5 size-5 shrink-0 text-muted-foreground"
          />
          <div className="space-y-3">
            <h2 className="text-sm font-medium">Not built yet</h2>
            <p className="text-sm text-muted-foreground">
              This section&apos;s management screens arrive in an upcoming stage. Until then it
              shows no sample rows or figures.
            </p>
            <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              {planned.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/dashboard">Back to dashboard</Link>
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
