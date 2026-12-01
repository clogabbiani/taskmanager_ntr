import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { NotificationKind, NotificationPrefs } from "@/features/notifications/model";
import type { EmailNotification } from "./content";
import type { QueueCandidate } from "./queue";

/** A notification with everything its email needs, as the jobs load it (service role). */
export type LoadedNotification = QueueCandidate & EmailNotification;

const SELECT = `id, kind, user_id, created_at, read_at, emailed_at,
  recipient:users!notifications_user_id_users_id_fk(email, display_name),
  actor:users!notifications_actor_id_users_id_fk(display_name),
  issue:issues(number, title, due_date, projects(key), statuses(name)),
  comment:comments(body_text, archived_at)`;

type Raw = {
  id: string;
  kind: NotificationKind;
  user_id: string;
  created_at: string;
  read_at: string | null;
  emailed_at: string | null;
  recipient: { email: string; display_name: string } | null;
  actor: { display_name: string } | null;
  issue: {
    number: number;
    title: string;
    due_date: string | null;
    projects: { key: string } | null;
    statuses: { name: string } | null;
  } | null;
  comment: { body_text: string | null; archived_at: string | null } | null;
};

function toLoaded(raw: Raw): LoadedNotification | null {
  if (!raw.recipient?.email) return null;
  const project = raw.issue?.projects?.key;
  return {
    id: raw.id,
    kind: raw.kind,
    user_id: raw.user_id,
    created_at: raw.created_at,
    read_at: raw.read_at,
    emailed_at: raw.emailed_at,
    recipient: { email: raw.recipient.email, name: raw.recipient.display_name },
    actorName: raw.actor?.display_name ?? null,
    issue:
      raw.issue && project
        ? {
            key: `${project}-${raw.issue.number}`,
            number: raw.issue.number,
            project_key: project,
            title: raw.issue.title,
            status_name: raw.issue.statuses?.name ?? null,
            due_date: raw.issue.due_date,
          }
        : null,
    // A deleted comment is not quoted.
    commentText: raw.comment && !raw.comment.archived_at ? raw.comment.body_text : null,
  };
}

/** Unread notifications created in [from, to], oldest first. */
export async function loadUnread(
  admin: SupabaseClient,
  window: { from: string; to?: string },
  options: { notEmailed?: boolean; userIds?: string[]; limit?: number } = {},
): Promise<LoadedNotification[]> {
  let query = admin.from("notifications").select(SELECT).is("read_at", null).gte("created_at", window.from);
  if (window.to) query = query.lte("created_at", window.to);
  if (options.notEmailed) query = query.is("emailed_at", null);
  if (options.userIds) query = query.in("user_id", options.userIds);
  const { data, error } = await query
    .order("created_at")
    .order("id")
    .limit(options.limit ?? 500);
  if (error) throw new Error(error.message);
  return (data as unknown as Raw[]).map(toLoaded).filter((n): n is LoadedNotification => n !== null);
}

export type PrefsRow = NotificationPrefs & { user_id: string };

export async function loadPrefs(admin: SupabaseClient, userIds: readonly string[]): Promise<Map<string, PrefsRow>> {
  if (userIds.length === 0) return new Map();
  const { data, error } = await admin
    .from("notification_prefs")
    .select("user_id, email_on_mention, email_on_assign, email_on_comment, email_digest")
    .in("user_id", [...new Set(userIds)]);
  if (error) throw new Error(error.message);
  return new Map((data as PrefsRow[]).map((p) => [p.user_id, p]));
}
