"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { FormProvider, useFieldArray, useForm, useFormContext } from "react-hook-form";
import type { z } from "zod";

import {
  DocumentBar,
  useDocumentWorkflow,
  type DocumentStatus,
} from "@/components/admin/content/document-workflow";
import { CheckboxField, EditorSection, TextField } from "@/components/admin/form/fields";
import { Button } from "@/components/ui/button";
import { navigationDocumentSchema, type NavigationDocument } from "@/lib/validations/cms";

type DocInput = z.input<typeof navigationDocumentSchema>;
type MenuName = "header" | "footerShop" | "footerHelp" | "footerCompany";

const EMPTY_LINK = { label: "", href: "", openInNewTab: false, isActive: true };

/** A list of links at `path` (a menu, or one item's children). */
function LinkList({
  path,
  title,
  max,
  withChildren = false,
}: {
  path: string;
  title: string;
  max: number;
  withChildren?: boolean;
}) {
  const { control } = useFormContext<DocInput>();
  const { fields, append, remove, move } = useFieldArray({
    control,
    name: path as MenuName,
    keyName: "key",
  });
  return (
    <div className="space-y-2">
      {fields.length === 0 ? (
        <p className="text-xs text-muted-foreground">No links.</p>
      ) : (
        <ol className="space-y-2" aria-label={title}>
          {fields.map((field, index) => (
            <li key={field.key} className="space-y-2 border border-border bg-background p-2">
              <div className="grid gap-2 sm:grid-cols-[1fr_1.4fr_auto] sm:items-end">
                <TextField name={`${path}.${index}.label`} label="Label" />
                <TextField name={`${path}.${index}.href`} label="Link" placeholder="/shop" />
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    disabled={index === 0}
                    onClick={() => move(index, index - 1)}
                    aria-label={`Move ${title} link ${index + 1} up`}
                  >
                    <ArrowUp aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    disabled={index === fields.length - 1}
                    onClick={() => move(index, index + 1)}
                    aria-label={`Move ${title} link ${index + 1} down`}
                  >
                    <ArrowDown aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => remove(index)}
                    aria-label={`Remove ${title} link ${index + 1}`}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </div>
              </div>
              <div className="flex flex-wrap gap-x-4">
                <CheckboxField name={`${path}.${index}.isActive`} label="Visible" />
                <CheckboxField name={`${path}.${index}.openInNewTab`} label="Open in a new tab" />
              </div>
              {withChildren ? (
                <div className="ml-4 border-l-2 border-border pl-3">
                  <p className="mb-1 text-xs font-medium">Menu links under this item</p>
                  <LinkList
                    path={`${path}.${index}.children`}
                    title={`${title} submenu`}
                    max={12}
                  />
                </div>
              ) : null}
            </li>
          ))}
        </ol>
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={fields.length >= max}
        onClick={() =>
          append((withChildren ? { ...EMPTY_LINK, children: [] } : EMPTY_LINK) as never)
        }
      >
        <Plus aria-hidden="true" data-icon="inline-start" /> Add link
      </Button>
    </div>
  );
}

/** Header (with one level of submenus) and footer link columns. */
export function NavigationEditor({
  value,
  published,
  status,
}: {
  value: NavigationDocument;
  published: NavigationDocument;
  status: DocumentStatus;
}) {
  const form = useForm<DocInput, unknown, NavigationDocument>({
    resolver: zodResolver(navigationDocumentSchema),
    defaultValues: value,
    mode: "onBlur",
  });
  const workflow = useDocumentWorkflow({
    documentKey: "navigation",
    form,
    initial: status,
    previewPath: "/",
  });

  return (
    <FormProvider {...form}>
      <form noValidate onSubmit={(event) => event.preventDefault()} className="space-y-4">
        <EditorSection
          title="Header menu"
          description="Top-level items. Items with links underneath open a mega menu on desktop and a drill-down on phones."
        >
          <LinkList path="header" title="Header" max={10} withChildren />
        </EditorSection>
        <div className="grid gap-4 lg:grid-cols-3">
          <EditorSection title="Footer: Shop">
            <LinkList path="footerShop" title="Footer Shop" max={12} />
          </EditorSection>
          <EditorSection title="Footer: Help">
            <LinkList path="footerHelp" title="Footer Help" max={12} />
          </EditorSection>
          <EditorSection title="Footer: Company">
            <LinkList path="footerCompany" title="Footer Company" max={12} />
          </EditorSection>
        </div>
        <p className="text-xs text-muted-foreground">
          Social links in the footer come from Settings → General. Mega-menu collection tiles show
          collections marked “Featured” in Collections.
        </p>
        <DocumentBar
          documentKey="navigation"
          label="Navigation"
          workflow={workflow}
          published={published}
        />
      </form>
    </FormProvider>
  );
}
