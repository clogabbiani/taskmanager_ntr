import type { SupabaseClient } from "@supabase/supabase-js";
import { COMMENT_COLUMNS, type CommentRow } from "./model";

export const commentKeys = {
  list: (issueId: string) => ["comments", issueId] as const,
  /** Who can be mentioned in a project: null means every workspace member. */
  readers: (projectId: string) => ["project-readers", projectId] as const,
};

/** Comments of an issue, oldest first, deleted ones excluded. */
export async function fetchComments(supabase: SupabaseClient, issueId: string): Promise<CommentRow[]> {
  const { data, error } = await supabase
    .from("comments")
    .select(COMMENT_COLUMNS)
    .eq("issue_id", issueId)
    .is("archived_at", null)
    .order("created_at", { ascending: true })
    .order("id");
  if (error) throw error;
  return data as CommentRow[];
}

/**
 * Ids of the users that can read a private project (its members); null for a
 * project open to the whole workspace.
 */
export async function fetchProjectReaders(supabase: SupabaseClient, projectId: string): Promise<string[] | null> {
  const { data, error } = await supabase
    .from("projects")
    .select("is_private, project_members(user_id)")
    .eq("id", projectId)
    .maybeSingle();
  if (error) throw error;
  const project = data as { is_private: boolean; project_members: { user_id: string }[] | null } | null;
  if (!project || !project.is_private) return null;
  return (project.project_members ?? []).map((m) => m.user_id);
}
