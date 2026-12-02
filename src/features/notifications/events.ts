import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { NotificationKind } from "./model";

/**
 * Tells the database that something happened on an issue (ADR-008). The
 * function `notify_issue_event` decides who gets a notification: followers,
 * mentioned people or new assignees, never the actor, never twice while unread.
 * Called by the server actions after the mutation succeeded; a failure here
 * must not fail the action, so errors are swallowed.
 */
export async function notifyIssueEvent(
  supabase: SupabaseClient,
  event: {
    issueId: string;
    kind: Exclude<NotificationKind, "due_soon">;
    commentId?: string | null;
    /** For `mention` and `assigned`: the people concerned. */
    recipients?: string[];
  },
): Promise<void> {
  if ((event.kind === "mention" || event.kind === "assigned") && !event.recipients?.length) return;
  try {
    await supabase.rpc("notify_issue_event", {
      p_issue_id: event.issueId,
      p_kind: event.kind,
      p_comment_id: event.commentId ?? null,
      p_recipients: event.recipients ?? null,
    });
  } catch {
    // Notifications are best effort.
  }
}
