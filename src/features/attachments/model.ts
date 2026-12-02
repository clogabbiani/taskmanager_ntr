import { z } from "zod";
import { MAX_ATTACHMENT_BYTES } from "./files";

export type AttachmentRow = {
  id: string;
  issue_id: string;
  comment_id: string | null;
  uploaded_by: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
};

export const ATTACHMENT_COLUMNS =
  "id, issue_id, comment_id, uploaded_by, storage_path, file_name, mime_type, size_bytes, created_at";

export const requestUploadSchema = z.object({
  issue_id: z.uuid(),
  file_name: z.string().min(1).max(500),
  size_bytes: z.number().int().positive().max(MAX_ATTACHMENT_BYTES),
  mime_type: z.string().max(200).nullish(),
});

export const confirmUploadSchema = z.object({
  issue_id: z.uuid(),
  path: z.string().min(1).max(400),
  file_name: z.string().min(1).max(500),
  mime_type: z.string().max(200).nullish(),
});

export type RequestUploadInput = z.input<typeof requestUploadSchema>;
export type ConfirmUploadInput = z.input<typeof confirmUploadSchema>;

/** Who uploaded a file and admins may delete it (CLAUDE.md §5.3). */
export function canDeleteAttachment(
  member: { id: string; role: "owner" | "admin" | "member" | "viewer" },
  attachment: Pick<AttachmentRow, "uploaded_by">,
): boolean {
  if (member.role === "viewer") return false;
  return attachment.uploaded_by === member.id || member.role === "owner" || member.role === "admin";
}
