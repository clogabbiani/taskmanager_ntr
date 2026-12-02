"use server";

/**
 * Notification mutations of the signed-in user: read state, following an
 * issue, email preferences. RLS limits every statement to the user's own rows.
 */
import { z } from "zod";
import { requireMember } from "@/features/auth/session";
import { dbErrorCode, fail, ok, type ActionResult } from "@/lib/action";
import { createClient } from "@/lib/supabase/server";
import { DEFAULT_PREFS, prefsSchema, type NotificationPrefs } from "./model";

const idSchema = z.uuid();

export async function markNotificationRead(id: string): Promise<ActionResult> {
  const member = await requireMember();
  if (!idSchema.safeParse(id).success) return fail("invalid");
  const supabase = await createClient();
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", member.id)
    .is("read_at", null);
  if (error) return fail(dbErrorCode(error));
  return ok(undefined);
}

export async function markAllNotificationsRead(): Promise<ActionResult> {
  const member = await requireMember();
  const supabase = await createClient();
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("user_id", member.id)
    .is("read_at", null);
  if (error) return fail(dbErrorCode(error));
  return ok(undefined);
}

/**
 * Follow or stop following an issue. Unfollowing keeps the row with
 * `muted = true`, so the user is not added again automatically.
 */
export async function setFollowing(issueId: string, follow: boolean): Promise<ActionResult<{ following: boolean }>> {
  const member = await requireMember();
  if (!idSchema.safeParse(issueId).success || typeof follow !== "boolean") return fail("invalid");
  const supabase = await createClient();
  const { error } = await supabase
    .from("issue_followers")
    .upsert({ issue_id: issueId, user_id: member.id, muted: !follow }, { onConflict: "issue_id,user_id" });
  if (error) return fail(dbErrorCode(error));
  return ok({ following: follow });
}

export async function updateNotificationPrefs(input: NotificationPrefs): Promise<ActionResult<NotificationPrefs>> {
  const member = await requireMember();
  const parsed = prefsSchema.safeParse({ ...DEFAULT_PREFS, ...input });
  if (!parsed.success) return fail("invalid");
  const supabase = await createClient();
  const { error } = await supabase
    .from("notification_prefs")
    .upsert({ user_id: member.id, ...parsed.data }, { onConflict: "user_id" });
  if (error) return fail(dbErrorCode(error));
  return ok(parsed.data);
}
