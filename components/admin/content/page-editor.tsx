"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowDown, ArrowUp, Eye, EyeOff, Loader2, Plus, Send, Trash2, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { FormProvider, useFieldArray, useForm, useFormContext, useWatch } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";

import { applyServerErrors } from "@/components/admin/content/document-workflow";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import {
  EditorSection,
  TextAreaField,
  TextField,
  selectClass,
} from "@/components/admin/form/fields";
import { CollectionChecklist } from "@/components/admin/form/pickers";
import { Button } from "@/components/ui/button";
import {
  deletePageAction,
  discardPageDraftAction,
  publishPageAction,
  savePageDraftAction,
  unpublishPageAction,
} from "@/lib/actions/admin-pages";
import { formatDateTime } from "@/lib/format/date";
import { cn } from "@/lib/utils";
import {
  PAGE_BLOCK_INFO,
  PAGE_BLOCK_TYPES,
  pageContentSchema,
  type PageBlockType,
  type PageContent,
} from "@/lib/validations/cms";

type Input = z.input<typeof pageContentSchema>;
type BlockInput = Input["blocks"][number];

function newBlock(type: PageBlockType): BlockInput {
  switch (type) {
    case "markdown":
      return { type, body: "" };
    case "faq":
      return { type, heading: "", items: [{ question: "", answer: "" }] };
    case "contact":
      return { type, heading: "", note: "" };
    case "sizeGuides":
      return { type, heading: "", sizeGuideIds: [] };
  }
}

function FaqItems({ prefix }: { prefix: string }) {
  const { control } = useFormContext();
  const { fields, append, remove, move } = useFieldArray({ control, name: `${prefix}.items` });
  return (
    <div className="space-y-2">
      <ol className="space-y-2" aria-label="Questions">
        {fields.map((field, index) => (
          <li key={field.id} className="space-y-2 border border-border bg-background p-2">
            <div className="flex items-center gap-1">
              <span className="flex-1 font-mono text-xs text-muted-foreground">Q{index + 1}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={index === 0}
                onClick={() => move(index, index - 1)}
                aria-label={`Move question ${index + 1} up`}
              >
                <ArrowUp aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={index === fields.length - 1}
                onClick={() => move(index, index + 1)}
                aria-label={`Move question ${index + 1} down`}
              >
                <ArrowDown aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => remove(index)}
                aria-label={`Remove question ${index + 1}`}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </div>
            <TextField name={`${prefix}.items.${index}.question`} label="Question" />
            <TextAreaField
              name={`${prefix}.items.${index}.answer`}
              label="Answer"
              rows={3}
              hint="Markdown: **bold**, [links](/pages/returns), lists."
            />
          </li>
        ))}
      </ol>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={fields.length >= 60}
        onClick={() => append({ question: "", answer: "" })}
      >
        <Plus aria-hidden="true" data-icon="inline-start" /> Add question
      </Button>
    </div>
  );
}

function BlockFields({
  index,
  sizeGuides,
}: {
  index: number;
  sizeGuides: Array<{ id: string; name: string }>;
}) {
  const p = `blocks.${index}`;
  const type = useWatch({ name: `${p}.type` }) as PageBlockType;
  switch (type) {
    case "markdown":
      return (
        <TextAreaField
          name={`${p}.body`}
          label="Text"
          rows={10}
          maxLength={20_000}
          hint="Markdown: ## headings, **bold**, - lists, [links](/shop). HTML is ignored."
        />
      );
    case "faq":
      return (
        <div className="space-y-3">
          <TextField name={`${p}.heading`} label="Heading (optional)" />
          <FaqItems prefix={p} />
        </div>
      );
    case "contact":
      return (
        <div className="space-y-3">
          <TextField name={`${p}.heading`} label="Heading (optional)" />
          <TextAreaField name={`${p}.note`} label="Note (optional)" rows={2} maxLength={500} />
          <p className="text-xs text-muted-foreground">
            Shows the support email and social links from Settings → General.
          </p>
        </div>
      );
    case "sizeGuides":
      return (
        <div className="space-y-3">
          <TextField name={`${p}.heading`} label="Heading (optional)" />
          <CollectionChecklist
            name={`${p}.sizeGuideIds`}
            label="Size guides"
            hint="Leave all unticked to show every size guide."
            collections={sizeGuides.map((guide) => ({ ...guide, isActive: true }))}
            ordered
          />
        </div>
      );
  }
}

export type PageEditorProps = {
  id: string;
  slug: string;
  status: "DRAFT" | "PUBLISHED";
  standard: boolean;
  hasDraft: boolean;
  draftUpdatedAt: string | null;
  publishedAt: string | null;
  values: PageContent;
  sizeGuides: Array<{ id: string; name: string }>;
};

/** Edit a content page as typed blocks; changes stay in a draft until published. */
export function PageEditor(props: PageEditorProps) {
  const router = useRouter();
  const form = useForm<Input, unknown, PageContent>({
    resolver: zodResolver(pageContentSchema),
    defaultValues: props.values,
    mode: "onBlur",
  });
  const { fields, append, remove, move } = useFieldArray({
    control: form.control,
    name: "blocks",
    keyName: "key",
  });
  const [stamp, setStamp] = useState(props.draftUpdatedAt);
  const [hasDraft, setHasDraft] = useState(props.hasDraft);
  const [status, setStatus] = useState(props.status);
  const [busy, setBusy] = useState<string | null>(null);
  const [newType, setNewType] = useState<PageBlockType>("markdown");
  const addId = useId();
  const dirty = form.formState.isDirty;

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const save = async (): Promise<string | null | false> => {
    if (!(await form.trigger())) {
      toast.error("Fix the highlighted fields first.");
      return false;
    }
    const value = form.getValues();
    const result = await savePageDraftAction({ id: props.id, value, base: stamp });
    if (!result.ok) {
      if (result.code === "CONFLICT") {
        toast.error(result.error, {
          action: { label: "Reload", onClick: () => window.location.reload() },
        });
      } else {
        applyServerErrors(form, result);
        toast.error(result.error);
      }
      return false;
    }
    setStamp(result.data.draftUpdatedAt);
    setHasDraft(result.data.hasDraft);
    form.reset(value);
    return result.data.draftUpdatedAt;
  };

  const run = async (name: string, task: () => Promise<void>) => {
    setBusy(name);
    try {
      await task();
    } finally {
      setBusy(null);
    }
  };

  const publish = () =>
    run("publish", async () => {
      const current = dirty ? await save() : stamp;
      if (current === false) return;
      const result = await publishPageAction({ id: props.id, draftUpdatedAt: current });
      if (!result.ok) {
        applyServerErrors(form, result, "");
        toast.error(result.error);
        return;
      }
      setStamp(null);
      setHasDraft(false);
      setStatus("PUBLISHED");
      toast.success("Published. The page is live.");
      router.refresh();
    });

  const previewHref = `/api/admin/preview?path=${encodeURIComponent(`/pages/${props.slug}`)}`;

  return (
    <FormProvider {...form}>
      <form noValidate onSubmit={(event) => event.preventDefault()} className="space-y-4">
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="min-w-0 space-y-4">
            <EditorSection title="Page">
              <TextField name="title" label="Title" maxLength={120} />
              <TextAreaField
                name="excerpt"
                label="Intro (optional)"
                rows={2}
                maxLength={300}
                hint="Shown under the title."
              />
            </EditorSection>
            <EditorSection
              title={`Content blocks (${fields.length})`}
              description="Shown top to bottom."
            >
              <ol className="space-y-3" aria-label="Content blocks">
                {fields.map((field, index) => (
                  <li key={field.key} className="space-y-3 border border-border bg-card/60 p-3">
                    <div className="flex items-center gap-1">
                      <span className="flex-1 text-sm font-medium">
                        {index + 1}. {PAGE_BLOCK_INFO[field.type].label}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={index === 0}
                        onClick={() => move(index, index - 1)}
                        aria-label={`Move block ${index + 1} up`}
                      >
                        <ArrowUp aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={index === fields.length - 1}
                        onClick={() => move(index, index + 1)}
                        aria-label={`Move block ${index + 1} down`}
                      >
                        <ArrowDown aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => remove(index)}
                        aria-label={`Remove block ${index + 1}`}
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </div>
                    <BlockFields index={index} sizeGuides={props.sizeGuides} />
                  </li>
                ))}
              </ol>
              {form.formState.errors.blocks?.root?.message ||
              form.formState.errors.blocks?.message ? (
                <p className="text-sm text-destructive">
                  {form.formState.errors.blocks?.root?.message ??
                    form.formState.errors.blocks?.message}
                </p>
              ) : null}
              <div className="flex flex-wrap items-end gap-2 border-t border-border pt-3">
                <div className="space-y-1.5">
                  <label htmlFor={addId} className="block text-xs font-medium">
                    New block
                  </label>
                  <select
                    id={addId}
                    value={newType}
                    onChange={(event) => setNewType(event.target.value as PageBlockType)}
                    className={cn(selectClass, "w-64")}
                  >
                    {PAGE_BLOCK_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {PAGE_BLOCK_INFO[type].label} — {PAGE_BLOCK_INFO[type].hint}
                      </option>
                    ))}
                  </select>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  disabled={fields.length >= 30}
                  onClick={() => append(newBlock(newType))}
                >
                  <Plus aria-hidden="true" data-icon="inline-start" /> Add block
                </Button>
              </div>
            </EditorSection>
          </div>
          <div className="min-w-0 space-y-4">
            <EditorSection title="Search engine listing">
              <TextField
                name="seoTitle"
                label="SEO title"
                maxLength={70}
                hint="Defaults to the title."
              />
              <TextAreaField
                name="seoDescription"
                label="Meta description"
                rows={3}
                maxLength={170}
                hint="Defaults to the intro."
              />
            </EditorSection>
            <EditorSection title="Visibility">
              <p className="text-sm">
                {status === "PUBLISHED" ? "Live at " : "Not published · "}
                <span className="font-mono text-xs">/pages/{props.slug}</span>
              </p>
              {status === "PUBLISHED" ? (
                <ConfirmDialog
                  trigger={
                    <Button type="button" variant="outline" size="sm" disabled={busy !== null}>
                      <EyeOff aria-hidden="true" data-icon="inline-start" /> Unpublish
                    </Button>
                  }
                  title="Unpublish this page?"
                  description={
                    props.standard
                      ? "It's linked from the footer and checkout, which will show a not-found page until you publish it again."
                      : "Visitors will get a not-found page until you publish it again."
                  }
                  confirmLabel="Unpublish"
                  destructive
                  onConfirm={async () => {
                    const result = await unpublishPageAction({ id: props.id });
                    if (!result.ok) {
                      toast.error(result.error);
                      return false;
                    }
                    setStatus("DRAFT");
                    toast.success("Unpublished");
                    router.refresh();
                  }}
                />
              ) : null}
              {!props.standard ? (
                <ConfirmDialog
                  trigger={
                    <Button type="button" variant="ghost" size="sm" disabled={busy !== null}>
                      <Trash2 aria-hidden="true" data-icon="inline-start" /> Delete page
                    </Button>
                  }
                  title="Delete this page?"
                  description="Its content is removed for good. Links to it will show a not-found page."
                  confirmLabel="Delete"
                  destructive
                  onConfirm={async () => {
                    const result = await deletePageAction({ id: props.id });
                    if (!result.ok) {
                      toast.error(result.error);
                      return false;
                    }
                    toast.success("Page deleted");
                    router.push("/admin/content/pages");
                  }}
                />
              ) : null}
            </EditorSection>
          </div>
        </div>

        <div className="sticky bottom-0 z-20 -mx-4 border-t border-border bg-background/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md sm:-mx-6 sm:px-6">
          <div className="flex flex-wrap items-center justify-end gap-2">
            <p className="mr-auto text-xs" role="status" aria-live="polite">
              {dirty ? (
                <span className="text-highlight">Unsaved changes</span>
              ) : hasDraft ? (
                <span>
                  Draft saved{stamp ? ` ${formatDateTime(new Date(stamp))}` : ""} · not live yet
                </span>
              ) : status === "PUBLISHED" ? (
                <span className="text-muted-foreground">Live version</span>
              ) : (
                <span className="text-muted-foreground">Not published yet</span>
              )}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy !== null}
              onClick={() =>
                run("preview", async () => {
                  if (dirty && (await save()) === false) return;
                  window.open(previewHref, "_blank", "noopener");
                })
              }
            >
              {busy === "preview" ? (
                <Loader2 aria-hidden="true" className="animate-spin" />
              ) : (
                <Eye aria-hidden="true" data-icon="inline-start" />
              )}
              Preview
            </Button>
            {hasDraft || dirty ? (
              <ConfirmDialog
                trigger={
                  <Button type="button" variant="outline" size="sm" disabled={busy !== null}>
                    <Undo2 aria-hidden="true" data-icon="inline-start" /> Discard
                  </Button>
                }
                title="Discard unpublished changes?"
                description="The editor goes back to the live version of this page."
                confirmLabel="Discard"
                destructive
                onConfirm={async () => {
                  const result = await discardPageDraftAction({ id: props.id });
                  if (!result.ok) {
                    toast.error(result.error);
                    return false;
                  }
                  toast.success("Draft discarded");
                  // Reload so the editor shows the live content.
                  window.location.reload();
                }}
              />
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy !== null || !dirty}
              onClick={() =>
                run("save", async () => {
                  const saved = await save();
                  if (saved !== false) {
                    toast.success(
                      saved
                        ? "Draft saved. It isn't live until you publish."
                        : "No changes from the live version.",
                    );
                  }
                })
              }
            >
              {busy === "save" ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
              Save draft
            </Button>
            <ConfirmDialog
              trigger={
                <Button
                  type="button"
                  size="sm"
                  disabled={busy !== null || (!dirty && !hasDraft && status === "PUBLISHED")}
                >
                  {busy === "publish" ? (
                    <Loader2 aria-hidden="true" className="animate-spin" />
                  ) : (
                    <Send aria-hidden="true" data-icon="inline-start" />
                  )}
                  Publish
                </Button>
              }
              title="Publish this page?"
              description="It goes live straight away."
              confirmLabel="Publish"
              onConfirm={publish}
            />
          </div>
        </div>
      </form>
    </FormProvider>
  );
}
