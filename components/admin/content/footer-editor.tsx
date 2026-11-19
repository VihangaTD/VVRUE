"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { FormProvider, useForm } from "react-hook-form";
import type { z } from "zod";

import {
  DocumentBar,
  useDocumentWorkflow,
  type DocumentStatus,
} from "@/components/admin/content/document-workflow";
import { CheckboxField, EditorSection, TextField } from "@/components/admin/form/fields";
import { footerDocumentSchema, type FooterDocument } from "@/lib/validations/cms";

type DocInput = z.input<typeof footerDocumentSchema>;

/** Footer copy. Links are edited under Navigation; legal name and socials under Settings. */
export function FooterEditor({
  value,
  published,
  status,
}: {
  value: FooterDocument;
  published: FooterDocument;
  status: DocumentStatus;
}) {
  const form = useForm<DocInput, unknown, FooterDocument>({
    resolver: zodResolver(footerDocumentSchema),
    defaultValues: value,
    mode: "onBlur",
  });
  const workflow = useDocumentWorkflow({
    documentKey: "footer",
    form,
    initial: status,
    previewPath: "/",
  });

  return (
    <FormProvider {...form}>
      <form noValidate onSubmit={(event) => event.preventDefault()} className="space-y-4">
        <EditorSection title="Footer copy">
          <TextField
            name="tagline"
            label="Tagline"
            maxLength={120}
            hint="Large italic line under the logo."
          />
          <TextField
            name="bottomLine"
            label="Bottom line"
            maxLength={120}
            hint="Small text opposite the copyright notice. Leave empty to hide."
          />
          <CheckboxField
            name="showPaymentMethods"
            label="Show accepted payment methods"
            description="Card and wallet badges above the copyright line."
          />
          <p className="text-xs text-muted-foreground">
            Footer links are in{" "}
            <Link href="/admin/content/navigation" className="underline underline-offset-4">
              Navigation
            </Link>
            . The legal name in the copyright line and social links are in{" "}
            <Link href="/admin/settings" className="underline underline-offset-4">
              Settings
            </Link>
            .
          </p>
        </EditorSection>
        <DocumentBar
          documentKey="footer"
          label="Footer"
          workflow={workflow}
          published={published}
        />
      </form>
    </FormProvider>
  );
}
