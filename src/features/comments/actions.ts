"use server";

/**
 * Comment mutations (CLAUDE.md §5.3). RLS decides who may write; the role is
 * checked here too, and each action leaves a row in activity_log.
 */
import { z } from "zod";
import { canWrite } from "@/features/auth/permissions";
import { requireMember } from "@/features/auth/session";
import { notifyIssueEvent } from "@/features/notifications/events";
import { dbErrorCode, fail, ok, type ActionResult } from "@/lib/action";
import { logActivity } from "@/lib/activity-log";
import { markdownToPlainText } from "@/lib/markdown";
import { createClient } from "@/lib/supabase/server";
import { mentionedUserIds, newlyMentioned } from "./mention";
import {
  canManageComment,
  COMMENT_COLUMNS,
  createCommentSchema,
  updateCommentSchema,
  type CommentRow,
  type CreateCommentInput,
} from "./model";

export async function createComment(input: CreateCommentInput): Promise<ActionResult<CommentRow>> {
  const member = await requireMember();
  if (!canWrite(member.role)) return fail("forbidden");
  const parsed = createCommentSchema.safeParse(input);
  if (!parsed.success) return fail(input.body_md?.trim() ? "invalid" : "comment_empty");
  const { issue_id, body_md, attachment_ids } = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("comments")
    .insert({ issue_id, author_id: member.id, body_md, body_text: markdownToPlainText(body_md) ?? "" })
    .select(COMMENT_COLUMNS)
    .single();
  if (error) return fail(dbErrorCode(error));
  const comment = data as CommentRow;

  if (attachment_ids.length > 0) {
    // Not fatal: the files stay attached to the issue even if the link to the comment fails.
    await supabase.rpc("attach_to_comment", { p_comment_id: comment.id, p_attachment_ids: attachment_ids });
  }
  await logActivity(supabase, issue_id, member.id, [{ action: "commented", new_value: { comment_id: comment.id } }]);

  // Mentions first: who is mentioned gets that notification instead of the one for followers.
  await notifyIssueEvent(supabase, {
    issueId: issue_id,
    kind: "mention",
    commentId: comment.id,
    recipients: mentionedUserIds(body_md),
  });
  await notifyIssueEvent(supabase, { issueId: issue_id, kind: "comment", commentId: comment.id });
  return ok(comment);
}

async function loadComment(id: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("comments").select(COMMENT_COLUMNS).eq("id", id).maybeSingle();
  return { supabase, comment: data as CommentRow | null };
}

export async function updateComment(input: { id: string; body_md: string }): Promise<ActionResult<CommentRow>> {
  const member = await requireMember();
  const parsed = updateCommentSchema.safeParse(input);
  if (!parsed.success) return fail(input.body_md?.trim() ? "invalid" : "comment_empty");

  const { supabase, comment } = await loadComment(parsed.data.id);
  if (!comment || comment.archived_at) return fail("not_found");
  if (!canManageComment(member, comment)) return fail("forbidden");
  if (comment.body_md === parsed.data.body_md) return ok(comment);

  const { data, error } = await supabase
    .from("comments")
    .update({
      body_md: parsed.data.body_md,
      body_text: markdownToPlainText(parsed.data.body_md) ?? "",
      edited_at: new Date().toISOString(),
    })
    .eq("id", comment.id)
    .select(COMMENT_COLUMNS)
    .maybeSingle();
  if (error) return fail(dbErrorCode(error));
  if (!data) return fail("forbidden");
  // An edit notifies only who was not mentioned before.
  await notifyIssueEvent(supabase, {
    issueId: comment.issue_id,
    kind: "mention",
    commentId: comment.id,
    recipients: newlyMentioned(comment.body_md, parsed.data.body_md),
  });
  return ok(data as CommentRow);
}

/** Soft delete: the row stays, hidden from the list. */
export async function deleteComment(id: string): Promise<ActionResult> {
  const member = await requireMember();
  if (!z.uuid().safeParse(id).success) return fail("invalid");

  const { supabase, comment } = await loadComment(id);
  if (!comment) return fail("not_found");
  if (comment.archived_at) return ok(undefined);
  if (!canManageComment(member, comment)) return fail("forbidden");

  const { data, error } = await supabase
    .from("comments")
    .update({ archived_at: new Date().toISOString() })
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) return fail(dbErrorCode(error));
  if (!data) return fail("forbidden");

  await logActivity(supabase, comment.issue_id, member.id, [
    { action: "archived", field: "comment", old_value: { comment_id: id, author_id: comment.author_id } },
  ]);
  return ok(undefined);
}
