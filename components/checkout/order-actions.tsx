"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cancelCheckoutAction } from "@/lib/actions/checkout";
import { useCart } from "@/lib/stores/cart-store";

function subscribeToSeconds(onTick: () => void) {
  const timer = window.setInterval(onTick, 1000);
  return () => window.clearInterval(timer);
}

/** Live "held for mm:ss" countdown; refreshes the page when the hold lapses. */
export function HoldCountdown({ expiresAt }: { expiresAt: string }) {
  const router = useRouter();
  const deadline = new Date(expiresAt).getTime();
  const remaining = useSyncExternalStore(
    subscribeToSeconds,
    () => Math.max(0, Math.floor((deadline - Date.now()) / 1000)),
    () => null,
  );
  const expired = remaining === 0;

  useEffect(() => {
    if (expired) router.refresh();
  }, [expired, router]);

  if (remaining === null) return <span className="font-mono">--:--</span>;
  const minutes = Math.floor(remaining / 60);
  const seconds = remaining % 60;
  return (
    <span className="font-mono tabular-nums" role="timer" aria-live="off">
      {String(minutes).padStart(2, "0")}:{String(seconds).padStart(2, "0")}
    </span>
  );
}

/** Ends an unpaid checkout and frees its stock right away, then returns to the bag. */
export function CancelCheckoutButton({ publicToken }: { publicToken: string }) {
  const router = useRouter();
  const refreshCart = useCart((state) => state.refresh);
  const [pending, setPending] = useState(false);

  return (
    <Button
      variant="outline"
      size="lg"
      className="w-full sm:w-auto"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        const result = await cancelCheckoutAction(publicToken);
        if (result.ok) {
          void refreshCart();
          toast("Checkout cancelled", {
            description: "Your items were released. Your bag is saved.",
          });
          router.push("/cart");
          return;
        }
        toast.error(result.error);
        setPending(false);
        router.refresh();
      }}
    >
      {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
      Cancel and edit bag
    </Button>
  );
}
