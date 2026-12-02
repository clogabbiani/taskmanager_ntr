import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_PREFS, type NotificationFilter, type NotificationPrefs, type NotificationRow } from "./model";

export const notificationKeys = {
  all: ["notifications"] as const,
  list: (filter: NotificationFilter) => ["notifications", "list", filter] as const,
  latest: () => ["notifications", "latest"] as const,
  unread: () => ["notifications", "unread"] as const,
  following: (issueId: string) => ["following", issueId] as const,
};

export const NOTIFICATIONS_PAGE_SIZE = 30;

const COLUMNS = "id, kind, issue_id, comment_id, actor_id, read_at, created_at, issues(number, title, projects(key))";

type Raw = Omit<NotificationRow, "issue"> & {
  issues: { number: number; title: string; projects: { key: string } | null } | null;
};

function toRow({ issues, ...rest }: Raw): NotificationRow {
  return {
    ...rest,
    issue: issues?.projects ? { number: issues.number, title: issues.title, project_key: issues.projects.key } : null,
  };
}

/** Notifications of the signed-in user (RLS), newest first. */
export async function fetchNotifications(
  supabase: SupabaseClient,
  {
    filter = "all",
    offset = 0,
    limit = NOTIFICATIONS_PAGE_SIZE,
  }: { filter?: NotificationFilter; offset?: number; limit?: number } = {},
): Promise<NotificationRow[]> {
  let query = supabase.from("notifications").select(COLUMNS);
  if (filter === "unread") query = query.is("read_at", null);
  if (filter === "read") query = query.not("read_at", "is", null);
  const { data, error } = await query
    .order("created_at", { ascending: false })
    .order("id")
    .range(offset, offset + limit - 1);
  if (error) throw error;
  return (data as unknown as Raw[]).map(toRow);
}

export async function fetchUnreadCount(supabase: SupabaseClient): Promise<number> {
  const { count, error } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .is("read_at", null);
  if (error) throw error;
  return count ?? 0;
}

/** True when the user follows the issue (a row that is not muted). */
export async function fetchFollowing(supabase: SupabaseClient, issueId: string, userId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from("issue_followers")
    .select("muted")
    .eq("issue_id", issueId)
    .eq("user_id", userId)
    .maybeSingle<{ muted: boolean }>();
  if (error) throw error;
  return data ? !data.muted : false;
}

/** Email preferences of the user; the defaults when the row is not there yet. */
export async function fetchPrefs(supabase: SupabaseClient, userId: string): Promise<NotificationPrefs> {
  const { data } = await supabase
    .from("notification_prefs")
    .select("email_on_mention, email_on_assign, email_on_comment, email_digest")
    .eq("user_id", userId)
    .maybeSingle<NotificationPrefs>();
  return data ?? DEFAULT_PREFS;
}
