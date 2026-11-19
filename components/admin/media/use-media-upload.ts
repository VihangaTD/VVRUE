"use client";

import { useCallback, useRef, useState } from "react";

import { createUploadTicketsAction, registerUploadAction } from "@/lib/actions/admin-media";
import { checkFile, MAX_FILES_PER_BATCH } from "@/lib/media/rules";
import type { MediaItem } from "@/lib/services/media";

export type UploadStatus = "queued" | "uploading" | "verifying" | "done" | "error";

export type UploadEntry = {
  key: string;
  name: string;
  size: number;
  previewUrl: string | null;
  kind: "image" | "video" | null;
  progress: number;
  status: UploadStatus;
  error: string | null;
  item: MediaItem | null;
};

const CONCURRENCY = 3;

type Ticket = {
  uploadUrl: string;
  fields: Record<string, string>;
  publicId: string;
  kind: "image" | "video";
};

/** Sends one file straight to Cloudinary with its signed fields, reporting progress. */
function sendToCloudinary(file: File, ticket: Ticket, onProgress: (fraction: number) => void) {
  return new Promise<{ public_id?: string }>((resolve, reject) => {
    const body = new FormData();
    for (const [key, value] of Object.entries(ticket.fields)) body.append(key, value);
    body.append("file", file);
    const request = new XMLHttpRequest();
    request.open("POST", ticket.uploadUrl);
    request.responseType = "json";
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    request.onload = () => {
      const response = request.response as {
        public_id?: string;
        error?: { message?: string };
      } | null;
      if (request.status >= 200 && request.status < 300 && response) resolve(response);
      else reject(new Error(response?.error?.message ?? `Upload failed (${request.status}).`));
    };
    request.onerror = () => reject(new Error("Network error while uploading."));
    request.send(body);
  });
}

/**
 * Upload queue: validates locally, gets one signed ticket per file from the
 * server, uploads directly to Cloudinary (3 at a time), then has the server
 * verify each file before it's added to the library.
 */
export function useMediaUpload({
  folder,
  onUploaded,
}: {
  folder: string;
  onUploaded?: (item: MediaItem) => void;
}) {
  const [entries, setEntries] = useState<UploadEntry[]>([]);
  const counter = useRef(0);

  const patch = useCallback((key: string, changes: Partial<UploadEntry>) => {
    setEntries((list) =>
      list.map((entry) => (entry.key === key ? { ...entry, ...changes } : entry)),
    );
  }, []);

  const addFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList).slice(0, MAX_FILES_PER_BATCH);
      const batch = files.map((file) => {
        counter.current += 1;
        const problem = checkFile(file);
        const kind = file.type.startsWith("video/")
          ? "video"
          : file.type.startsWith("image/")
            ? "image"
            : null;
        return {
          file,
          entry: {
            key: `${counter.current}-${file.name}`,
            name: file.name,
            size: file.size,
            previewUrl: kind === "image" && !problem ? URL.createObjectURL(file) : null,
            kind,
            progress: 0,
            status: problem ? "error" : "queued",
            error: problem,
            item: null,
          } satisfies UploadEntry,
        };
      });
      setEntries((list) => [...batch.map((row) => row.entry), ...list]);

      const valid = batch.filter((row) => row.entry.status === "queued");
      if (valid.length === 0) return;

      const tickets = await createUploadTicketsAction({
        folder,
        files: valid.map(({ file }) => ({ name: file.name, type: file.type, size: file.size })),
      });
      if (!tickets.ok) {
        for (const row of valid) patch(row.entry.key, { status: "error", error: tickets.error });
        return;
      }

      const jobs = valid.map((row, index) => async () => {
        const result = tickets.data[index];
        if (!result || result.error !== null) {
          patch(row.entry.key, {
            status: "error",
            error: result?.error ?? "Couldn't prepare the upload.",
          });
          return;
        }
        try {
          patch(row.entry.key, { status: "uploading" });
          const uploaded = await sendToCloudinary(row.file, result.ticket, (fraction) =>
            patch(row.entry.key, { progress: Math.round(fraction * 100) }),
          );
          patch(row.entry.key, { status: "verifying", progress: 100 });
          const registered = await registerUploadAction({
            publicId: uploaded.public_id ?? result.ticket.publicId,
            kind: result.ticket.kind,
            folder,
            originalFilename: row.file.name,
          });
          if (!registered.ok) throw new Error(registered.error);
          patch(row.entry.key, { status: "done", item: registered.data });
          onUploaded?.(registered.data);
        } catch (error) {
          patch(row.entry.key, {
            status: "error",
            error: error instanceof Error ? error.message : "Upload failed.",
          });
        }
      });

      const queue = [...jobs];
      await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
          while (queue.length > 0) await queue.shift()?.();
        }),
      );
    },
    [folder, onUploaded, patch],
  );

  const clearFinished = useCallback(() => {
    setEntries((list) => {
      for (const entry of list) {
        if (entry.status === "done" || entry.status === "error") {
          if (entry.previewUrl) URL.revokeObjectURL(entry.previewUrl);
        }
      }
      return list.filter((entry) => entry.status !== "done" && entry.status !== "error");
    });
  }, []);

  return { entries, addFiles, clearFinished };
}
