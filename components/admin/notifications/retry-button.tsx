"use client";

import { Loader2, RotateCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { retryNotificationAction } from "@/lib/actions/admin-notifications";

/** Requeues a failed notification and tries it now. Sent emails are never sent twice. */
export function RetryNotificationButton({ eventId, label }: { eventId: string; label: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={pending}
      aria-label={`Retry: ${label}`}
      onClick={async () => {
        setPending(true);
        const result = await retryNotificationAction({ eventId });
        setPending(false);
        if (!result.ok) {
          toast.error(result.error);
        } else if (result.data.status === "PROCESSED") {
          toast.success(result.data.result ? `Done: ${result.data.result}` : "Sent");
        } else {
          toast.error(`Still failing: ${result.data.error ?? "try again later"}`);
        }
        router.refresh();
      }}
    >
      {pending ? (
        <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
      ) : (
        <RotateCw aria-hidden="true" data-icon="inline-start" />
      )}
      Retry
    </Button>
  );
}
