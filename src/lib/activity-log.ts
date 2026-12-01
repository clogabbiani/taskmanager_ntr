import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

export type ActivityEntry = {
  action: "created" | "updated" | "commented" | "attached" | "archived" | "restored" | "moved";
  field?: string | null;
  old_value?: unknown;
  new_value?: unknown;
};

/**
 * Appends rows to activity_log for an issue (CLAUDE.md §5.3). The log is for
 * people, not an audit trail: a failure here never fails the action.
 */
export async function logActivity(supabase: SupabaseClient, issueId: string, actorId: string, rows: ActivityEntry[]) {
  if (rows.length === 0) return;
  await supabase.from("activity_log").insert(
    rows.map((r) => ({
      issue_id: issueId,
      actor_id: actorId,
      action: r.action,
      field: r.field ?? null,
      old_value: r.old_value ?? null,
      new_value: r.new_value ?? null,
    })),
  );
}
