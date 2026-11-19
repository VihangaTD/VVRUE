"use client";

import { Loader2, Send } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { sendTestEmailAction } from "@/lib/actions/admin-notifications";

export function TestEmailForm({ defaultTo }: { defaultTo: string }) {
  const id = useId();
  const router = useRouter();
  const [to, setTo] = useState(defaultTo);
  const [pending, setPending] = useState(false);
  return (
    <form
      className="flex flex-col gap-2 sm:flex-row sm:items-end"
      onSubmit={async (event) => {
        event.preventDefault();
        setPending(true);
        const result = await sendTestEmailAction({ to });
        setPending(false);
        if (result.ok) toast.success(`Test email sent to ${to}. Check the inbox (and spam).`);
        else toast.error(result.fieldErrors?.to ?? result.error);
        router.refresh();
      }}
    >
      <div className="flex-1 space-y-1.5">
        <label htmlFor={`${id}-to`} className="text-sm font-medium">
          Send a test email to
        </label>
        <Input
          id={`${id}-to`}
          type="email"
          value={to}
          onChange={(event) => setTo(event.target.value)}
          required
          className="bg-card"
        />
      </div>
      <Button type="submit" variant="outline" disabled={pending || !to}>
        {pending ? (
          <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
        ) : (
          <Send aria-hidden="true" data-icon="inline-start" />
        )}
        Send test
      </Button>
    </form>
  );
}
