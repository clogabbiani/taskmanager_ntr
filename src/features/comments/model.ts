import { z } from "zod";

/** Longest comment accepted (Markdown source). */
export const COMMENT_MAX_LENGTH = 20_000;

export type CommentRow = {
  id: string;
  issue_id: string;
  author_id: string;
  body_md: string;
  edited_at: string | null;
  archived_at: string | null;
  created_at: string;
};

export const COMMENT_COLUMNS = "id, issue_id, author_id, body_md, edited_at, archived_at, created_at";

const body = z.string().trim().min(1).max(COMMENT_MAX_LENGTH);

export const createCommentSchema = z.object({
  issue_id: z.uuid(),
  body_md: body,
  /** Files uploaded while writing (dropped or pasted in the editor). */
  attachment_ids: z.array(z.uuid()).max(20).default([]),
});

export const updateCommentSchema = z.object({ id: z.uuid(), body_md: body });

export type CreateCommentInput = z.input<typeof createCommentSchema>;

/** Authors manage their own comments, admins and owners all of them (CLAUDE.md §5.3). */
export function canManageComment(
  member: { id: string; role: "owner" | "admin" | "member" | "viewer" },
  comment: Pick<CommentRow, "author_id">,
): boolean {
  if (member.role === "viewer") return false;
  return comment.author_id === member.id || member.role === "owner" || member.role === "admin";
}
