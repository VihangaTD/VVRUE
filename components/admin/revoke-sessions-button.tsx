"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { revokeOtherSessionsAction } from "@/lib/actions/admin-auth";

export function RevokeSessionsButton({ disabled }: { disabled: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <Button
      variant="outline"
      size="sm"
      disabled={disabled || pending}
      onClick={() =>
        startTransition(async () => {
          const result = await revokeOtherSessionsAction({});
          if (!result.ok) {
            toast.error(result.error);
            if (result.code === "UNAUTHORIZED") router.push("/admin/login");
            return;
          }
          toast.success(
            result.data.revoked === 0
              ? "No other sessions were active."
              : `Signed out ${result.data.revoked} other session${result.data.revoked === 1 ? "" : "s"}.`,
          );
          router.refresh();
        })
      }
    >
      {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
      Sign out other sessions
    </Button>
  );
}
