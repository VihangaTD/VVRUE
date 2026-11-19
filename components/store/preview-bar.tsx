"use client";

import { Eye } from "lucide-react";
import { usePathname } from "next/navigation";
import { Suspense } from "react";

function ExitLink({ path }: { path: string }) {
  return (
    // A plain link: the exit route must run on the server (no prefetch).
    <a
      href={`/api/preview/exit?path=${encodeURIComponent(path)}`}
      className="underline underline-offset-4 hover:text-highlight"
    >
      Exit preview
    </a>
  );
}

function ExitWithPath() {
  return <ExitLink path={usePathname()} />;
}

/** Shown only in Draft Mode so an admin never mistakes a preview for the live site. */
export function PreviewBar() {
  return (
    <div
      role="status"
      className="dark fixed inset-x-0 bottom-0 z-50 flex items-center justify-center gap-3 border-t border-highlight bg-background px-4 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] text-xs text-foreground"
    >
      <Eye aria-hidden="true" className="size-4 text-highlight" />
      <span>Previewing unpublished changes.</span>
      <Suspense fallback={<ExitLink path="/" />}>
        <ExitWithPath />
      </Suspense>
    </div>
  );
}
