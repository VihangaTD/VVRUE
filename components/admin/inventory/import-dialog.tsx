"use client";

import { FileUp, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { toast } from "sonner";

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
import { Input } from "@/components/ui/input";
import { applyImportAction, previewImportAction } from "@/lib/actions/admin-inventory";
import { cn } from "@/lib/utils";

type Preview = Extract<Awaited<ReturnType<typeof previewImportAction>>, { ok: true }>["data"];

/**
 * CSV import in two steps: preview (validates every row against current
 * stock, writes nothing) then apply (re-validates and commits all rows in one
 * transaction).
 */
export function ImportDialog() {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [csv, setCsv] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [reason, setReason] = useState<"RESTOCK" | "CORRECTION">("CORRECTION");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"preview" | "apply" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setCsv(null);
    setFileName("");
    setPreview(null);
    setNote("");
    setError(null);
  };

  const readFile = async (file: File | undefined) => {
    setPreview(null);
    setError(null);
    if (!file) return;
    if (file.size > 1024 * 1024) return setError("File is larger than 1 MB.");
    setFileName(file.name);
    const text = await file.text();
    setCsv(text);
    setBusy("preview");
    const result = await previewImportAction({ csv: text });
    setBusy(null);
    if (!result.ok) return setError(result.error);
    setPreview(result.data);
  };

  const canApply = preview !== null && preview.errors.length === 0 && preview.changes.length > 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <FileUp aria-hidden="true" data-icon="inline-start" /> Import CSV
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[90dvh] w-[calc(100vw-1.5rem)] flex-col sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import stock from CSV</DialogTitle>
          <DialogDescription>
            Columns: <code className="font-mono">sku</code> plus{" "}
            <code className="font-mono">stock</code> (new on-hand count) or{" "}
            <code className="font-mono">adjust</code> (e.g. 5 or -2), and/or{" "}
            <code className="font-mono">low_stock_threshold</code>. An exported file works as a
            template; other columns are ignored.
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto">
          <div className="space-y-1">
            <label htmlFor={`${id}-file`} className="block text-xs font-medium">
              CSV file (up to 1 MB, 5,000 rows)
            </label>
            <Input
              id={`${id}-file`}
              type="file"
              accept=".csv,text/csv"
              onChange={(event) => void readFile(event.target.files?.[0])}
              className="bg-card"
            />
            {fileName ? <p className="text-xs text-muted-foreground">{fileName}</p> : null}
          </div>
          {busy === "preview" ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 aria-hidden="true" className="size-4 animate-spin" /> Checking the file…
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          {preview ? (
            <div className="space-y-3">
              <p className="text-sm" role="status">
                {preview.changes.length} change{preview.changes.length === 1 ? "" : "s"},{" "}
                {preview.unchanged} unchanged,{" "}
                <span className={cn(preview.errors.length > 0 && "font-medium text-destructive")}>
                  {preview.errors.length} error{preview.errors.length === 1 ? "" : "s"}
                </span>
              </p>
              {preview.errors.length > 0 ? (
                <ul
                  className="max-h-40 space-y-1 overflow-y-auto border border-destructive/40 bg-destructive/5 p-2 text-xs"
                  aria-label="Errors"
                >
                  {preview.errors.map((issue, index) => (
                    <li key={`${issue.line}-${index}`}>
                      Line {issue.line}
                      {issue.sku ? ` (${issue.sku})` : ""}: {issue.message}
                    </li>
                  ))}
                </ul>
              ) : null}
              {preview.changes.length > 0 ? (
                <div className="max-h-56 overflow-auto border border-border">
                  <table className="w-full text-xs">
                    <caption className="sr-only">Changes to apply</caption>
                    <thead className="sticky top-0 bg-card">
                      <tr className="text-left text-muted-foreground">
                        <th className="p-2 font-medium">SKU</th>
                        <th className="p-2 font-medium">Stock</th>
                        <th className="p-2 font-medium">Low at</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.changes.map((change) => (
                        <tr key={change.sku} className="border-t border-border">
                          <td className="p-2">
                            <span className="font-mono">{change.sku}</span>
                            <span className="block text-muted-foreground">{change.label}</span>
                          </td>
                          <td className="p-2 font-mono whitespace-nowrap">
                            {change.currentStock} → {change.newStock}
                            {change.delta !== 0 ? (
                              <span
                                className={change.delta > 0 ? "text-success" : "text-destructive"}
                              >
                                {" "}
                                ({change.delta > 0 ? "+" : ""}
                                {change.delta})
                              </span>
                            ) : null}
                          </td>
                          <td className="p-2 font-mono">
                            {change.currentThreshold === change.newThreshold
                              ? change.newThreshold
                              : `${change.currentThreshold} → ${change.newThreshold}`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
              {canApply ? (
                <div className="grid gap-2 sm:grid-cols-[10rem_1fr]">
                  <div className="space-y-1">
                    <label htmlFor={`${id}-reason`} className="block text-xs font-medium">
                      Record as
                    </label>
                    <select
                      id={`${id}-reason`}
                      value={reason}
                      onChange={(event) => setReason(event.target.value as typeof reason)}
                      className="h-10 w-full border border-input bg-card px-2 text-sm"
                    >
                      <option value="CORRECTION">Correction (stocktake)</option>
                      <option value="RESTOCK">Restock (delivery)</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor={`${id}-note`} className="block text-xs font-medium">
                      Note (optional)
                    </label>
                    <Input
                      id={`${id}-note`}
                      value={note}
                      maxLength={200}
                      onChange={(event) => setNote(event.target.value)}
                      placeholder="e.g. November stocktake"
                      className="bg-card"
                    />
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={busy !== null}>
            Cancel
          </Button>
          <Button
            disabled={!canApply || busy !== null || !csv}
            onClick={async () => {
              if (!csv) return;
              setBusy("apply");
              const result = await applyImportAction({ csv, reason, note: note || undefined });
              setBusy(null);
              if (!result.ok) {
                setError(result.error);
                return;
              }
              toast.success(
                `Imported: ${result.data.applied} variant${result.data.applied === 1 ? "" : "s"} updated`,
                {
                  description: `+${result.data.unitsAdded} / −${result.data.unitsRemoved} units`,
                },
              );
              setOpen(false);
              reset();
              router.refresh();
            }}
          >
            {busy === "apply" ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
            Apply {preview?.changes.length ?? 0} change{preview?.changes.length === 1 ? "" : "s"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
