"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { Button } from "@/components/ui/button";
import { unsubscribeSubscriberAction } from "@/lib/actions/admin-subscribers";

export function UnsubscribeButton({ id, email }: { id: string; email: string }) {
  const router = useRouter();
  return (
    <ConfirmDialog
      trigger={
        <Button type="button" variant="ghost" size="sm" aria-label={`Unsubscribe ${email}`}>
          Unsubscribe
        </Button>
      }
      title={`Unsubscribe ${email}?`}
      description={
        <p>
          Use this when someone asks to stop. They can only rejoin themselves, through the signup
          form.
        </p>
      }
      confirmLabel="Unsubscribe"
      destructive
      onConfirm={async () => {
        const result = await unsubscribeSubscriberAction({ id });
        if (!result.ok) {
          toast.error(result.error);
          return false;
        }
        toast.success(`${email} unsubscribed`);
        router.refresh();
      }}
    />
  );
}
