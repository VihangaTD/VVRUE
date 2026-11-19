"use client";

import { Eye, History, Loader2, RotateCcw, Send, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { FieldValues, UseFormReturn, UseFormSetError } from "react-hook-form";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  discardContentDraftAction,
  listRevisionsAction,
  publishContentAction,
  restoreRevisionAction,
  saveContentDraftAction,
} from "@/lib/actions/admin-content";
import type { AdminActionResult } from "@/lib/auth/admin-action";
import { formatDateTime } from "@/lib/format/date";
import type { ContentDocumentKey } from "@/lib/validations/cms";

export type DocumentStatus = {
  hasDraft: boolean;
  draftUpdatedAt: string | null;
  draftUpdatedBy: string | null;
  publishedAt: string | null;
  publishedBy: string | null;
  version: number;
};

/** Maps server field errors (paths like "value.sections.0.heading") onto the form. */
export function applyServerErrors<T extends FieldValues>(
  form: { setError: UseFormSetError<T> },
  result: Extract<AdminActionResult<unknown>, { ok: false }>,
  prefix = "value.",
) {
  for (const [path, message] of Object.entries(result.fieldErrors ?? {})) {
    const field = path.startsWith(prefix) ? path.slice(prefix.length) : path;
    if (field) form.setError(field as never, { type: "server", message });
  }
}

function conflictToast(message: string) {
  toast.error(message, {
    action: { label: "Reload", onClick: () => window.location.reload() },
    duration: 10_000,
  });
}

/**
 * Draft → preview → publish for one content document. The form holds the
 * editor's values; this tracks the saved draft's timestamp (for conflict
 * checks) and the published version.
 */
export function useDocumentWorkflow<T extends FieldValues>({
  documentKey,
  form,
  initial,
  previewPath,
}: {
  documentKey: ContentDocumentKey;
  form: UseFormReturn<T>;
  initial: DocumentStatus;
  previewPath: string;
}) {
  const router = useRouter();
  const [status, setStatus] = useState(initial);
  const [busy, setBusy] = useState<"save" | "publish" | "discard" | "preview" | null>(null);
  const dirty = form.formState.isDirty;

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  /** Validates and saves the draft. Returns the new draft timestamp, or false on failure. */
  const save = async (): Promise<string | null | false> => {
    const valid = await form.trigger();
    if (!valid) {
      toast.error("Fix the highlighted fields first.");
      return false;
    }
    const value = form.getValues();
    const result = await saveContentDraftAction({
      key: documentKey,
      value,
      base: status.draftUpdatedAt,
    });
    if (!result.ok) {
      if (result.code === "CONFLICT") conflictToast(result.error);
      else {
        applyServerErrors(form, result);
        toast.error(result.error);
      }
      return false;
    }
    setStatus((current) => ({
      ...current,
      hasDraft: result.data.hasDraft,
      draftUpdatedAt: result.data.draftUpdatedAt,
      draftUpdatedBy: result.data.hasDraft ? "you" : null,
    }));
    form.reset(value);
    return result.data.draftUpdatedAt;
  };

  const saveDraft = async () => {
    setBusy("save");
    const saved = await save();
    setBusy(null);
    if (saved === false) return;
    toast.success(
      saved ? "Draft saved. It isn't live until you publish." : "No changes from the live version.",
    );
  };

  const preview = async () => {
    setBusy("preview");
    const stamp = dirty ? await save() : status.draftUpdatedAt;
    setBusy(null);
    if (stamp === false) return;
    window.open(`/api/admin/preview?path=${encodeURIComponent(previewPath)}`, "_blank", "noopener");
  };

  const publish = async () => {
    setBusy("publish");
    const stamp = dirty ? await save() : status.draftUpdatedAt;
    if (stamp === false) return setBusy(null);
    if (!stamp) {
      setBusy(null);
      toast.info("Nothing to publish: this matches the live version.");
      return;
    }
    const result = await publishContentAction({ key: documentKey, draftUpdatedAt: stamp });
    setBusy(null);
    if (!result.ok) {
      if (result.code === "CONFLICT") conflictToast(result.error);
      else {
        applyServerErrors(form, result, "");
        toast.error(result.error);
      }
      return;
    }
    setStatus((current) => ({
      ...current,
      hasDraft: false,
      draftUpdatedAt: null,
      draftUpdatedBy: null,
      publishedAt: result.data.publishedAt,
      publishedBy: "you",
      version: result.data.version,
    }));
    toast.success("Published. The store now shows these changes.");
    router.refresh();
  };

  const discard = async (published: T) => {
    setBusy("discard");
    const result = await discardContentDraftAction({ key: documentKey });
    setBusy(null);
    if (!result.ok) {
      toast.error(result.error);
      return false;
    }
    form.reset(published);
    setStatus((current) => ({
      ...current,
      hasDraft: false,
      draftUpdatedAt: null,
      draftUpdatedBy: null,
    }));
    toast.success("Draft discarded");
    router.refresh();
  };

  const restore = async (version: number) => {
    const result = await restoreRevisionAction({ key: documentKey, version });
    if (!result.ok) {
      toast.error(result.error);
      return false;
    }
    form.reset(result.data.value as unknown as T);
    setStatus((current) => ({
      ...current,
      hasDraft: true,
      draftUpdatedAt: result.data.draftUpdatedAt,
      draftUpdatedBy: "you",
    }));
    toast.success(`Version ${version} loaded into the draft. Publish to make it live.`);
  };

  return { status, busy, dirty, saveDraft, preview, publish, discard, restore };
}

type Workflow<T extends FieldValues> = ReturnType<typeof useDocumentWorkflow<T>>;

type Revision = { version: number; createdAt: string; publishedBy: string | null };

/** Loads the version list each time the History panel is opened. */
function useRevisions(documentKey: ContentDocumentKey) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Revision[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const show = async () => {
    setOpen(true);
    setRows(null);
    setError(null);
    const result = await listRevisionsAction({ key: documentKey });
    if (result.ok) setRows(result.data);
    else setError(result.error);
  };
  return { open, setOpen, rows, error, show };
}

function HistorySheet<T extends FieldValues>({
  workflow,
  history,
}: {
  workflow: Workflow<T>;
  history: ReturnType<typeof useRevisions>;
}) {
  const { open, rows, error } = history;
  const onOpenChange = history.setOpen;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Published versions</SheetTitle>
          <SheetDescription>
            Restoring loads a version into the draft. Nothing changes on the store until you
            publish.
          </SheetDescription>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto px-4 pb-4">
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : rows === null ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 aria-hidden="true" className="size-4 animate-spin" /> Loading…
            </p>
          ) : rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing has been published yet.</p>
          ) : (
            <ol className="divide-y divide-border border border-border" aria-label="Versions">
              {rows.map((row, index) => (
                <li key={row.version} className="flex items-center justify-between gap-3 p-3">
                  <div className="min-w-0 text-sm">
                    <p className="font-medium">
                      Version {row.version}
                      {index === 0 && workflow.status.version === row.version ? (
                        <span className="ml-2 border border-border px-1 text-[0.75rem]">Live</span>
                      ) : null}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(new Date(row.createdAt))}
                      {row.publishedBy ? ` · ${row.publishedBy}` : " · before editing"}
                    </p>
                  </div>
                  <ConfirmDialog
                    trigger={
                      <Button variant="outline" size="sm">
                        <RotateCcw aria-hidden="true" data-icon="inline-start" /> Restore
                      </Button>
                    }
                    title={`Load version ${row.version} into the draft?`}
                    description={
                      workflow.dirty || workflow.status.hasDraft
                        ? "This replaces your current draft and unsaved edits."
                        : "You can review and preview it before publishing."
                    }
                    confirmLabel="Load into draft"
                    onConfirm={async () => {
                      const ok = await workflow.restore(row.version);
                      if (ok === false) return false;
                      onOpenChange(false);
                    }}
                  />
                </li>
              ))}
            </ol>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** Sticky footer with the document's status and draft/publish controls. */
export function DocumentBar<T extends FieldValues>({
  documentKey,
  label,
  workflow,
  published,
}: {
  documentKey: ContentDocumentKey;
  label: string;
  workflow: Workflow<T>;
  /** The live value, restored into the form when the draft is discarded. */
  published: T;
}) {
  const history = useRevisions(documentKey);
  const { status, busy, dirty } = workflow;
  const working = busy !== null;

  const state = dirty ? (
    <span className="text-highlight">Unsaved changes</span>
  ) : status.hasDraft ? (
    <span>
      Draft saved
      {status.draftUpdatedAt ? ` ${formatDateTime(new Date(status.draftUpdatedAt))}` : ""}
      {status.draftUpdatedBy ? ` by ${status.draftUpdatedBy}` : ""} · not live yet
    </span>
  ) : status.publishedAt ? (
    <span className="text-muted-foreground">
      Live · version {status.version} · published {formatDateTime(new Date(status.publishedAt))}
      {status.publishedBy ? ` by ${status.publishedBy}` : ""}
    </span>
  ) : (
    <span className="text-muted-foreground">Live version (never edited here)</span>
  );

  return (
    <div className="sticky bottom-0 z-20 -mx-4 border-t border-border bg-background/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md sm:-mx-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <p className="mr-auto text-xs" role="status" aria-live="polite">
          {state}
        </p>
        <Button type="button" variant="ghost" size="sm" onClick={() => void history.show()}>
          <History aria-hidden="true" data-icon="inline-start" /> History
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void workflow.preview()}
          disabled={working}
        >
          {busy === "preview" ? (
            <Loader2 aria-hidden="true" className="animate-spin" />
          ) : (
            <Eye aria-hidden="true" data-icon="inline-start" />
          )}
          Preview
        </Button>
        {status.hasDraft || dirty ? (
          <ConfirmDialog
            trigger={
              <Button type="button" variant="outline" size="sm" disabled={working}>
                <Undo2 aria-hidden="true" data-icon="inline-start" /> Discard
              </Button>
            }
            title="Discard unpublished changes?"
            description={`The ${label.toLowerCase()} editor goes back to what's live on the store.`}
            confirmLabel="Discard"
            destructive
            onConfirm={() => workflow.discard(published)}
          />
        ) : null}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void workflow.saveDraft()}
          disabled={working || !dirty}
        >
          {busy === "save" ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          Save draft
        </Button>
        <ConfirmDialog
          trigger={
            <Button type="button" size="sm" disabled={working || (!dirty && !status.hasDraft)}>
              {busy === "publish" ? (
                <Loader2 aria-hidden="true" className="animate-spin" />
              ) : (
                <Send aria-hidden="true" data-icon="inline-start" />
              )}
              Publish
            </Button>
          }
          title={`Publish ${label.toLowerCase()} changes?`}
          description="They go live on the store straight away. The current version is kept in History."
          confirmLabel="Publish"
          onConfirm={() => workflow.publish()}
        />
      </div>
      <HistorySheet workflow={workflow} history={history} />
    </div>
  );
}
