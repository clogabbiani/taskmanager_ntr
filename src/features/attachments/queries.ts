import type { SupabaseClient } from "@supabase/supabase-js";
import { ATTACHMENTS_BUCKET, SIGNED_URL_SECONDS } from "./files";
import { ATTACHMENT_COLUMNS, type AttachmentRow } from "./model";

export const attachmentKeys = {
  list: (issueId: string) => ["attachments", issueId] as const,
  signedUrl: (path: string) => ["attachment-url", path] as const,
};

/** Signed URLs are asked again a while before they expire. */
export const SIGNED_URL_STALE_MS = (SIGNED_URL_SECONDS - 600) * 1000;

/** Attachments of an issue, oldest first. */
export async function fetchAttachments(supabase: SupabaseClient, issueId: string): Promise<AttachmentRow[]> {
  const { data, error } = await supabase
    .from("attachments")
    .select(ATTACHMENT_COLUMNS)
    .eq("issue_id", issueId)
    .order("created_at", { ascending: true })
    .order("id");
  if (error) throw error;
  return data as AttachmentRow[];
}

/** One-hour signed URL of an object (CLAUDE.md §3.5). The Storage policy decides who gets one. */
export async function fetchSignedUrl(supabase: SupabaseClient, path: string): Promise<string> {
  const { data, error } = await supabase.storage.from(ATTACHMENTS_BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS);
  if (error || !data) throw error ?? new Error("signed url");
  return data.signedUrl;
}
