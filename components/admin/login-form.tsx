"use client";

import { m } from "motion/react";
import { ArrowRight, Eye, EyeOff, Loader2, Lock } from "lucide-react";
import { useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";

import { BRAND } from "@/lib/brand";
import { EASE_OUT_EXPO } from "@/components/animations/easing";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { loginAction, type LoginState } from "@/lib/actions/admin-auth";

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="lg" className="h-12 w-full" disabled={pending}>
      {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
      {pending ? "Signing in…" : "Sign in"}
      {pending ? null : <ArrowRight data-icon="inline-end" aria-hidden="true" />}
    </Button>
  );
}

/**
 * Admin sign-in form. Posts to a Server Action, so it also works before
 * JavaScript loads. Errors are generic by design.
 */
export function LoginForm({ next, notice }: { next: string; notice: string | null }) {
  const [state, formAction] = useActionState<LoginState, FormData>(loginAction, {
    error: null,
    email: "",
    attempt: 0,
  });
  const [showPassword, setShowPassword] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);

  // After a failed attempt the password field is cleared; put the cursor back in it.
  useEffect(() => {
    if (state.error) passwordRef.current?.focus();
  }, [state]);

  return (
    <m.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: EASE_OUT_EXPO, delay: 0.05 }}
      className="w-full max-w-sm space-y-8"
    >
      <div className="space-y-3">
        <p className="eyebrow text-muted-foreground">{BRAND.name} Admin</p>
        <h1 className="display text-6xl">Sign in</h1>
        <p className="text-sm text-muted-foreground">
          Private back office for the {BRAND.name} store.
        </p>
      </div>

      {notice && !state.error ? (
        <p role="status" className="border border-border bg-card px-4 py-3 text-sm">
          {notice}
        </p>
      ) : null}

      <form action={formAction} className="space-y-5" noValidate={false}>
        <input type="hidden" name="next" value={next} />
        <div className="space-y-1.5">
          <label htmlFor="admin-email" className="block text-xs font-medium">
            Email
          </label>
          <Input
            id="admin-email"
            name="email"
            type="email"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            defaultValue={state.email}
            aria-invalid={state.error ? true : undefined}
            aria-describedby={state.error ? "login-error" : undefined}
            className="h-12 md:h-12"
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="admin-password" className="block text-xs font-medium">
            Password
          </label>
          <div className="relative">
            <Input
              ref={passwordRef}
              id="admin-password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              required
              maxLength={1024}
              aria-invalid={state.error ? true : undefined}
              aria-describedby={state.error ? "login-error" : undefined}
              className="h-12 pr-12 md:h-12"
            />
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              className="absolute inset-y-0 right-0 grid w-12 place-items-center text-muted-foreground hover:text-foreground"
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
            >
              {showPassword ? (
                <EyeOff aria-hidden="true" className="size-4" />
              ) : (
                <Eye aria-hidden="true" className="size-4" />
              )}
            </button>
          </div>
        </div>

        <div aria-live="assertive" className="min-h-0">
          {state.error ? (
            <m.p
              key={state.attempt}
              id="login-error"
              role="alert"
              initial={{ opacity: 0, x: -4 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.2 }}
              className="border-l-2 border-destructive bg-destructive/5 px-3 py-2 text-sm text-destructive"
            >
              {state.error}
            </m.p>
          ) : null}
        </div>

        <SubmitButton />
      </form>

      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <Lock aria-hidden="true" className="size-3.5" />
        Authorised staff only. Sign-ins are logged.
      </p>
    </m.div>
  );
}
