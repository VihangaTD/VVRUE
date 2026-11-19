"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";

import { applyServerErrors } from "@/components/admin/content/document-workflow";
import { TextField } from "@/components/admin/form/fields";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { createPageAction } from "@/lib/actions/admin-pages";
import { slugifyValue } from "@/lib/catalog/query";
import { newPageSchema } from "@/lib/validations/cms";

type Input = z.input<typeof newPageSchema>;

/** Creates a page as an unpublished draft and opens its editor. */
export function NewPageDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [slugTouched, setSlugTouched] = useState(false);
  const form = useForm<Input>({
    resolver: zodResolver(newPageSchema),
    defaultValues: { title: "", slug: "" },
  });

  const submit = form.handleSubmit(async (values) => {
    const result = await createPageAction(values);
    if (!result.ok) {
      applyServerErrors(form, result, "");
      toast.error(result.error);
      return;
    }
    toast.success("Page created as a draft");
    setOpen(false);
    router.push(`/admin/content/pages/${result.data.id}`);
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus aria-hidden="true" data-icon="inline-start" /> New page
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New page</DialogTitle>
          <DialogDescription>It stays hidden until you publish it.</DialogDescription>
        </DialogHeader>
        <FormProvider {...form}>
          <form noValidate onSubmit={(event) => void submit(event)} className="space-y-3">
            <TextField
              name="title"
              label="Title"
              onChange={(event) => {
                form.setValue("title", event.target.value);
                if (!slugTouched) form.setValue("slug", slugifyValue(event.target.value));
              }}
            />
            <TextField
              name="slug"
              label="URL"
              hint="Shown as /pages/your-url"
              onKeyDown={() => setSlugTouched(true)}
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={form.formState.isSubmitting}>
                {form.formState.isSubmitting ? (
                  <Loader2 aria-hidden="true" className="animate-spin" />
                ) : null}
                Create page
              </Button>
            </DialogFooter>
          </form>
        </FormProvider>
      </DialogContent>
    </Dialog>
  );
}

/** One-click creation of a missing standard page from its template. */
export function CreateStandardPageButton({ title, slug }: { title: string; slug: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const result = await createPageAction({ title, slug });
        setBusy(false);
        if (!result.ok) return void toast.error(result.error);
        router.push(`/admin/content/pages/${result.data.id}`);
      }}
    >
      {busy ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
      Create {title}
    </Button>
  );
}
