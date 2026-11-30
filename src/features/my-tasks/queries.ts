/** Cross-project queries for "I miei task". Run in the browser with the user's session (RLS). */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { IssueRow, StatusRow } from "@/features/issues/model";
import { ISSUE_COLUMNS, toIssueRow } from "@/features/issues/queries";

export type MyProject = { id: string; key: string; name: string; color: string };
export type MyIssue = IssueRow & { project: MyProject };

/** Under ["issues"]: issue mutations patch and invalidate it like every other list. */
export const myIssuesKey = (userId: string) => ["issues", "mine", userId] as const;
export const myStatusesKey = (projectIds: readonly string[]) => ["statuses", "mine", [...projectIds].sort()] as const;

const CHUNK = 100;

/**
 * Non-archived issues assigned to the user in active projects, any status
 * (the page drops the done ones, so a status change is reflected at once).
 * Ids are read first and fetched in chunks to keep the request URLs short.
 */
export async function fetchMyIssues(supabase: SupabaseClient, userId: string): Promise<MyIssue[]> {
  const { data: assigned, error } = await supabase.from("issue_assignees").select("issue_id").eq("user_id", userId);
  if (error) throw error;
  const ids = (assigned as { issue_id: string }[]).map((a) => a.issue_id);

  const out: MyIssue[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) {
    const { data, error: chunkError } = await supabase
      .from("issues")
      .select(`${ISSUE_COLUMNS}, projects!inner(id, key, name, color, archived_at)`)
      .in("id", ids.slice(i, i + CHUNK))
      .is("archived_at", null)
      .is("projects.archived_at", null);
    if (chunkError) throw chunkError;
    type Raw = Parameters<typeof toIssueRow>[0] & { projects: MyProject & { archived_at: string | null } };
    for (const raw of data as unknown as Raw[]) {
      const { projects, ...issue } = raw;
      out.push({
        ...toIssueRow(issue),
        project: { id: projects.id, key: projects.key, name: projects.name, color: projects.color },
      });
    }
  }
  return out;
}

export async function fetchStatusesOf(supabase: SupabaseClient, projectIds: readonly string[]): Promise<StatusRow[]> {
  if (projectIds.length === 0) return [];
  const { data, error } = await supabase
    .from("statuses")
    .select("id, project_id, name, category, position, color")
    .in("project_id", [...projectIds])
    .order("position");
  if (error) throw error;
  return data as StatusRow[];
}
