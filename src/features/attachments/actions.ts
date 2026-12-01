"use server";

/**
 * Attachment mutations (CLAUDE.md §3.5, §5.3; ADR-010). Upload in three steps:
 *   1. requestUpload   permission + size check, signed upload URL for a path we choose
 *   2. the browser sends the file straight to Storage with that URL
 *   3. confirmUpload   checks what actually landed and writes the attachments row
 * Everything runs with the session of the user: Storage policies and RLS apply,
 * the service role key is not involved.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { canWrite } from "@/features/auth/permissions";
import { requireMember } from "@/features/auth/session";
import { dbErrorCode, fail, ok, type ActionResult } from "@/lib/action";
import { logActivity } from "@/lib/activity-log";
import { createClient } from "@/lib/supabase/server";
import {
  ATTACHMENTS_BUCKET,
  displayFileName,
  MAX_ATTACHMENT_BYTES,
  normaliseMimeType,
  parseStoragePath,
  storagePath,
  uploadProblem,
} from "./files";
import {
  ATTACHMENT_COLUMNS,
  canDeleteAttachment,
  confirmUploadSchema,
  requestUploadSchema,
  type AttachmentRow,
  type ConfirmUploadInput,
  type RequestUploadInput,
} from "./model";

const DENIED = /row-level security|not authorized|unauthorized|permission/i;

export async function requestUpload(input: RequestUploadInput): Promise<ActionResult<{ path: string; token: string }>> {
  const member = await requireMember();
  if (!canWrite(member.role)) return fail("forbidden");
  const problem = uploadProblem(input.size_bytes);
  if (problem) return fail(problem);
  const parsed = requestUploadSchema.safeParse(input);
  if (!parsed.success) return fail("invalid");

  const supabase = await createClient();
  // RLS: the issue is returned only to who can read it.
  const { data: issue } = await supabase
    .from("issues")
    .select("id, archived_at")
    .eq("id", parsed.data.issue_id)
    .maybeSingle<{ id: string; archived_at: string | null }>();
  if (!issue) return fail("not_found");
  if (issue.archived_at) return fail("forbidden");

  const path = storagePath(member.workspaceId, issue.id, randomUUID(), parsed.data.file_name);
  const { data, error } = await supabase.storage.from(ATTACHMENTS_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return fail(DENIED.test(error?.message ?? "") ? "forbidden" : "upload_failed");
  return ok({ path: data.path, token: data.token });
}

export async function confirmUpload(input: ConfirmUploadInput): Promise<ActionResult<AttachmentRow>> {
  const member = await requireMember();
  if (!canWrite(member.role)) return fail("forbidden");
  const parsed = confirmUploadSchema.safeParse(input);
  if (!parsed.success) return fail("invalid");
  const { issue_id, path } = parsed.data;

  const parts = parseStoragePath(path);
  if (!parts || parts.issueId !== issue_id || parts.workspaceId !== member.workspaceId) return fail("invalid");

  const supabase = await createClient();
  const bucket = supabase.storage.from(ATTACHMENTS_BUCKET);
  // Size and type come from Storage, not from the browser.
  const { data: info, error: infoError } = await bucket.info(path);
  if (infoError || !info) return fail("upload_failed");
  const size = Number(info.size ?? 0);
  if (uploadProblem(size)) {
    await bucket.remove([path]);
    return fail(size > MAX_ATTACHMENT_BYTES ? "file_too_large" : "empty_file");
  }

  const fileName = displayFileName(parsed.data.file_name);
  const { data, error } = await supabase
    .from("attachments")
    .insert({
      issue_id,
      uploaded_by: member.id,
      storage_path: path,
      file_name: fileName,
      mime_type: normaliseMimeType(info.contentType ?? parsed.data.mime_type),
      size_bytes: size,
    })
    .select(ATTACHMENT_COLUMNS)
    .single();
  if (error) {
    await bucket.remove([path]);
    return fail(dbErrorCode(error));
  }
  const attachment = data as AttachmentRow;
  await logActivity(supabase, issue_id, member.id, [
    { action: "attached", new_value: { attachment_id: attachment.id, file_name: fileName } },
  ]);
  return ok(attachment);
}

/** Removes the file from Storage, then its row. */
export async function deleteAttachment(id: string): Promise<ActionResult> {
  const member = await requireMember();
  if (!z.uuid().safeParse(id).success) return fail("invalid");

  const supabase = await createClient();
  const { data } = await supabase.from("attachments").select(ATTACHMENT_COLUMNS).eq("id", id).maybeSingle();
  const attachment = data as AttachmentRow | null;
  if (!attachment) return fail("not_found");
  if (!canDeleteAttachment(member, attachment)) return fail("forbidden");

  const { error: storageError } = await supabase.storage.from(ATTACHMENTS_BUCKET).remove([attachment.storage_path]);
  if (storageError) return fail("generic");
  const { error } = await supabase.from("attachments").delete().eq("id", id);
  if (error) return fail(dbErrorCode(error));

  await logActivity(supabase, attachment.issue_id, member.id, [
    { action: "archived", field: "attachment", old_value: { attachment_id: id, file_name: attachment.file_name } },
  ]);
  return ok(undefined);
}
