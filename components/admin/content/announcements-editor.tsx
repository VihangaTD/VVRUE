"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { FormProvider, useFieldArray, useForm } from "react-hook-form";
import type { z } from "zod";

import {
  DocumentBar,
  useDocumentWorkflow,
  type DocumentStatus,
} from "@/components/admin/content/document-workflow";
import { CheckboxField, EditorSection, TextField } from "@/components/admin/form/fields";
import { DateTimeField } from "@/components/admin/form/pickers";
import { Button } from "@/components/ui/button";
import { announcementsDocumentSchema, type AnnouncementsDocument } from "@/lib/validations/cms";

type DocInput = z.input<typeof announcementsDocumentSchema>;

/** Messages in the strip above the header; the first visible one shows first. */
export function AnnouncementsEditor({
  value,
  published,
  status,
}: {
  value: AnnouncementsDocument;
  published: AnnouncementsDocument;
  status: DocumentStatus;
}) {
  const form = useForm<DocInput, unknown, AnnouncementsDocument>({
    resolver: zodResolver(announcementsDocumentSchema),
    defaultValues: value,
    mode: "onBlur",
  });
  const { fields, append, remove, move } = useFieldArray({
    control: form.control,
    name: "items",
    keyName: "key",
  });
  const workflow = useDocumentWorkflow({
    documentKey: "announcements",
    form,
    initial: status,
    previewPath: "/",
  });

  return (
    <FormProvider {...form}>
      <form noValidate onSubmit={(event) => event.preventDefault()} className="space-y-4">
        <EditorSection
          title={`Messages (${fields.length})`}
          description="Rotates in the strip above the header. Keep each message short."
        >
          {fields.length === 0 ? (
            <p className="border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              No messages. The strip is hidden.
            </p>
          ) : (
            <ol className="space-y-2" aria-label="Announcement messages">
              {fields.map((field, index) => (
                <li key={field.key} className="space-y-3 border border-border bg-background p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-muted-foreground">{index + 1}</span>
                    <CheckboxField name={`items.${index}.isActive`} label="Visible" />
                    <span className="flex-1" />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      disabled={index === 0}
                      onClick={() => move(index, index - 1)}
                      aria-label={`Move message ${index + 1} up`}
                    >
                      <ArrowUp aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      disabled={index === fields.length - 1}
                      onClick={() => move(index, index + 1)}
                      aria-label={`Move message ${index + 1} down`}
                    >
                      <ArrowDown aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => remove(index)}
                      aria-label={`Remove message ${index + 1}`}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </div>
                  <TextField
                    name={`items.${index}.message`}
                    label="Message"
                    maxLength={140}
                    placeholder="Free shipping on orders over $150"
                  />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <TextField name={`items.${index}.linkLabel`} label="Link text (optional)" />
                    <TextField
                      name={`items.${index}.linkHref`}
                      label="Link (optional)"
                      placeholder="/sale"
                    />
                    <DateTimeField name={`items.${index}.startsAt`} label="Show from (optional)" />
                    <DateTimeField name={`items.${index}.endsAt`} label="Hide after (optional)" />
                  </div>
                </li>
              ))}
            </ol>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={fields.length >= 10}
            onClick={() =>
              append({
                message: "",
                linkLabel: "",
                linkHref: "",
                isActive: true,
                startsAt: "",
                endsAt: "",
              })
            }
          >
            <Plus aria-hidden="true" data-icon="inline-start" /> Add message
          </Button>
        </EditorSection>
        <DocumentBar
          documentKey="announcements"
          label="Announcement bar"
          workflow={workflow}
          published={published}
        />
      </form>
    </FormProvider>
  );
}
