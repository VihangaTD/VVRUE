"use client";

import { Loader2, RotateCcw, ShoppingBag } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ImageReveal } from "@/components/animations/image-reveal";
import { Reveal } from "@/components/animations/reveal";
import { TextReveal } from "@/components/animations/text-reveal";
import { MediaImage } from "@/components/shared/media-image";
import { CartDrawer, type CartDrawerLine } from "@/components/store/cart/cart-drawer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export function CartDrawerDemo({
  lines,
  subtotal,
  currency,
  freeShippingThreshold,
}: {
  lines: CartDrawerLine[];
  subtotal: number;
  currency: string;
  freeShippingThreshold: number | null;
}) {
  const [open, setOpen] = useState(false);
  const [empty, setEmpty] = useState(false);
  return (
    <div className="flex flex-wrap gap-3">
      <Button
        onClick={() => {
          setEmpty(false);
          setOpen(true);
        }}
      >
        <ShoppingBag data-icon="inline-start" aria-hidden="true" />
        Open sample bag
      </Button>
      <Button
        variant="outline"
        onClick={() => {
          setEmpty(true);
          setOpen(true);
        }}
      >
        Open empty bag
      </Button>
      <CartDrawer
        open={open}
        onOpenChange={setOpen}
        lines={empty ? [] : lines}
        subtotal={empty ? 0 : subtotal}
        currency={currency}
        freeShippingThreshold={freeShippingThreshold}
      />
    </div>
  );
}

export function ButtonStatesDemo() {
  const [loading, setLoading] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        disabled={loading}
        aria-busy={loading || undefined}
        onClick={() => {
          setLoading(true);
          window.setTimeout(() => {
            setLoading(false);
            toast.success("Saved", { description: "Example success toast." });
          }, 1200);
        }}
      >
        {loading ? (
          <Loader2 data-icon="inline-start" aria-hidden="true" className="animate-spin" />
        ) : null}
        {loading ? "Saving…" : "Trigger loading state"}
      </Button>
      <Button
        variant="outline"
        onClick={() => toast.error("Something went wrong", { description: "Example error toast." })}
      >
        Error toast
      </Button>
      <Button disabled>Disabled</Button>
    </div>
  );
}

export function FormDemo() {
  const [email, setEmail] = useState("not-an-email");
  const invalid = !/^\S+@\S+\.\S+$/.test(email);
  return (
    <form className="grid max-w-md gap-5" noValidate onSubmit={(event) => event.preventDefault()}>
      <div className="grid gap-2">
        <Label htmlFor="demo-name">Name</Label>
        <Input id="demo-name" placeholder="Jordan" autoComplete="off" />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="demo-email">Email</Label>
        <Input
          id="demo-email"
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? "demo-email-error" : undefined}
        />
        {invalid ? (
          <p id="demo-email-error" className="text-xs text-destructive">
            Enter a valid email address.
          </p>
        ) : null}
      </div>
      <div className="grid gap-2">
        <Label htmlFor="demo-note">Order note</Label>
        <Textarea id="demo-note" placeholder="Anything we should know?" rows={3} />
      </div>
    </form>
  );
}

export function MotionDemo({
  image,
}: {
  image: { url: string; width: number | null; height: number | null } | null;
}) {
  const [run, setRun] = useState(0);
  return (
    <div className="space-y-8">
      <Button variant="outline" size="sm" onClick={() => setRun((value) => value + 1)}>
        <RotateCcw data-icon="inline-start" aria-hidden="true" />
        Replay animations
      </Button>
      <div key={run} className="grid gap-8 md:grid-cols-2">
        <div className="space-y-6">
          <div>
            <p className="eyebrow mb-2 text-muted-foreground">TextReveal · 45ms stagger · 400ms</p>
            <TextReveal
              text="Washed until it feels like yours"
              as="p"
              trigger="mount"
              className="display text-4xl sm:text-5xl"
            />
          </div>
          <Reveal className="border border-border p-5">
            <p className="eyebrow mb-1 text-muted-foreground">Reveal · 400ms fade + 16px lift</p>
            <p className="text-sm">Scroll-triggered once, then stays put. No scroll hijacking.</p>
          </Reveal>
        </div>
        <div>
          <p className="eyebrow mb-2 text-muted-foreground">ImageReveal · 400ms wipe + settle</p>
          {image ? (
            <ImageReveal className="aspect-[16/10] bg-ink">
              <MediaImage
                src={image.url}
                alt="Collection artwork (demo illustration)"
                width={image.width ?? 1600}
                height={image.height ?? 900}
                sizes="(min-width: 768px) 45vw, 100vw"
                className="size-full object-cover"
              />
            </ImageReveal>
          ) : null}
        </div>
      </div>
    </div>
  );
}
