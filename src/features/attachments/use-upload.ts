"use client";

import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ActionError, errorMessage, unwrap } from "@/features/issues/hooks";
import { queryKeys } from "@/features/issues/queries";
import { t } from "@/i18n/format";
import { it } from "@/i18n/it";
import { useSupabase } from "@/lib/supabase/use-supabase";
import { confirmUpload, requestUpload } from "./actions";
import { ATTACHMENTS_BUCKET, displayFileName, uploadProblem } from "./files";
import type { AttachmentRow } from "./model";
import { attachmentKeys } from "./queries";

export type PendingUpload = { key: string; name: string };

export type Uploader = {
  /** Uploads the files one after the other; returns the ones that made it. */
  upload: (files: File[], options?: { silent?: boolean }) => Promise<AttachmentRow[]>;
  /** Files being sent right now. */
  pending: PendingUpload[];
};

/**
 * Upload of attachments to an issue (ADR-010): signed upload URL from the
 * server, file sent by the browser straight to Storage, then the confirmation
 * that writes the row. Problems are reported with a toast, file by file.
 */
export function useAttachmentUpload(issueId: string | undefined): Uploader {
  const supabase = useSupabase();
  const qc = useQueryClient();
  const [pending, setPending] = useState<PendingUpload[]>([]);

  const upload = useCallback<Uploader["upload"]>(
    async (files, options) => {
      if (!issueId) return [];
      const done: AttachmentRow[] = [];
      for (const file of files) {
        const name = displayFileName(file.name || "file");
        const problem = uploadProblem(file.size);
        if (problem) {
          toast.error(t(problem === "file_too_large" ? it.attachments.tooLarge : it.attachments.emptyFile, { name }));
          continue;
        }
        const key = crypto.randomUUID();
        setPending((list) => [...list, { key, name }]);
        try {
          const mime_type = file.type || null;
          const { path, token } = await unwrap(
            requestUpload({ issue_id: issueId, file_name: name, size_bytes: file.size, mime_type }),
          );
          const { error } = await supabase.storage
            .from(ATTACHMENTS_BUCKET)
            .uploadToSignedUrl(path, token, file, file.type ? { contentType: file.type } : undefined);
          if (error) throw new ActionError("upload_failed");
          done.push(await unwrap(confirmUpload({ issue_id: issueId, path, file_name: name, mime_type })));
        } catch (error) {
          const specific = error instanceof ActionError && error.code !== "upload_failed" && error.code !== "generic";
          toast.error(specific ? `${name}: ${errorMessage(error)}` : t(it.attachments.failed, { name }));
        } finally {
          setPending((list) => list.filter((p) => p.key !== key));
        }
      }
      if (done.length > 0) {
        void qc.invalidateQueries({ queryKey: attachmentKeys.list(issueId) });
        void qc.invalidateQueries({ queryKey: queryKeys.activity(issueId) });
        if (!options?.silent) {
          toast.success(
            done.length === 1
              ? t(it.attachments.uploaded, { name: done[0]!.file_name })
              : t(it.attachments.uploadedMany, { n: done.length }),
          );
        }
      }
      return done;
    },
    [issueId, supabase, qc],
  );

  return { upload, pending };
}
