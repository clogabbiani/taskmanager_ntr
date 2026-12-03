import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { emailEnabled } from "@/features/email/enabled";
import { loadUnread, type LoadedNotification } from "@/features/email/load";
import { RESEND_BATCH_LIMIT, sendEmails, sendingDisabled } from "@/features/email/mailer";
import { processEmailQueue, type QueueReport } from "@/features/email/process-queue";
import { renderDigestEmail } from "@/features/email/render";
import { buildWorkspaceExport } from "@/features/export/workspace-export";
import { appUrl } from "@/lib/server-env";
import { cleanOrphanUploads, type CleanupResult } from "./orphan-uploads";
import { backupsToPrune, digestSince, dueSoonDates, isBackupDay, romeTime } from "./schedule";

export const BACKUPS_BUCKET = "backups";

type StepResult<T> = ({ ok: true } & T) | { ok: false; error: string };

export type DailyReport = {
  date: string;
  dueSoon: StepResult<{ issues: number; notifications: number }>;
  digest: StepResult<{ recipients: number; sent: number; skipped?: string }>;
  backup: StepResult<{ ran: boolean; files: string[]; pruned: string[] }>;
  /** Weekly removal of uploads that never got their `attachments` row. */
  cleanup: StepResult<CleanupResult>;
  emailQueue: StepResult<{ report: QueueReport }>;
};

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** One step: a failure is reported and does not stop the others. */
async function step<T>(run: () => Promise<T>): Promise<StepResult<T>> {
  try {
    return { ok: true, ...(await run()) };
  } catch (error) {
    return { ok: false, error: message(error) };
  }
}

/**
 * `due_soon` for the open issues due today or tomorrow (CLAUDE.md §5.4). The
 * database notifies the assignees and skips who still has the previous
 * reminder unread (ADR-008).
 */
async function notifyDueSoon(admin: SupabaseClient, now: Date) {
  const [today, tomorrow] = dueSoonDates(now);
  const { data, error } = await admin
    .from("issues")
    .select("id, statuses!inner(category), issue_assignees!inner(user_id)")
    .is("archived_at", null)
    .gte("due_date", today)
    .lte("due_date", tomorrow)
    .neq("statuses.category", "done")
    .limit(1000);
  if (error) throw new Error(error.message);

  let notifications = 0;
  const issues = (data ?? []) as { id: string }[];
  for (const issue of issues) {
    const { data: count, error: rpcError } = await admin.rpc("notify_issue_event", {
      p_issue_id: issue.id,
      p_kind: "due_soon",
    });
    if (rpcError) throw new Error(rpcError.message);
    notifications += Number(count ?? 0);
  }
  return { issues: issues.length, notifications };
}

/**
 * Daily digest (CLAUDE.md §5.4): to who chose it, the notifications of the last
 * 24 hours they have not read yet; nobody gets an empty one.
 */
async function sendDigests(admin: SupabaseClient, now: Date) {
  // Emails switched off (Phase 2): no digest, and no reason to read who wants one.
  if (!emailEnabled()) return { recipients: 0, sent: 0, skipped: "email_disabled" };
  const { data, error } = await admin.from("notification_prefs").select("user_id").eq("email_digest", "daily");
  if (error) throw new Error(error.message);
  const userIds = ((data ?? []) as { user_id: string }[]).map((p) => p.user_id);
  if (userIds.length === 0) return { recipients: 0, sent: 0 };

  const unread = await loadUnread(admin, { from: digestSince(now) }, { userIds, limit: 2000 });
  const byUser = new Map<string, LoadedNotification[]>();
  // Newest first inside each digest.
  for (const n of [...unread].reverse()) byUser.set(n.user_id, [...(byUser.get(n.user_id) ?? []), n]);
  if (byUser.size === 0) return { recipients: 0, sent: 0 };

  const disabled = sendingDisabled();
  if (disabled) return { recipients: byUser.size, sent: 0, skipped: disabled };

  const url = appUrl();
  const messages = await Promise.all(
    [...byUser.values()].map((list) => renderDigestEmail(list[0]!.recipient, list, url)),
  );
  let sent = 0;
  for (let i = 0; i < messages.length; i += RESEND_BATCH_LIMIT) {
    const result = await sendEmails(messages.slice(i, i + RESEND_BATCH_LIMIT));
    sent += result.outcomes.filter((o) => o.ok).length;
  }
  return { recipients: byUser.size, sent };
}

/**
 * Weekly export (CLAUDE.md §6.5): on Mondays one JSON per workspace in the
 * private bucket `backups`, keeping the last 8. `force` runs it on any day.
 */
async function weeklyBackup(admin: SupabaseClient, now: Date, force: boolean) {
  if (!force && !isBackupDay(now)) return { ran: false, files: [], pruned: [] };
  const { date } = romeTime(now);
  const { data: workspaces, error } = await admin.from("workspaces").select("id, slug");
  if (error) throw new Error(error.message);

  const bucket = admin.storage.from(BACKUPS_BUCKET);
  const files: string[] = [];
  const pruned: string[] = [];
  for (const workspace of (workspaces ?? []) as { id: string; slug: string }[]) {
    const body = JSON.stringify(await buildWorkspaceExport(admin, workspace.id, "backup", now));
    const path = `${workspace.slug}/${date}.json`;
    const { error: uploadError } = await bucket.upload(path, body, { contentType: "application/json", upsert: true });
    if (uploadError) throw new Error(uploadError.message);
    files.push(path);

    const { data: existing, error: listError } = await bucket.list(workspace.slug, { limit: 1000 });
    if (listError) throw new Error(listError.message);
    const old = backupsToPrune((existing ?? []).map((f) => f.name)).map((name) => `${workspace.slug}/${name}`);
    if (old.length > 0) {
      const { error: removeError } = await bucket.remove(old);
      if (removeError) throw new Error(removeError.message);
      pruned.push(...old);
    }
  }
  return { ran: true, files, pruned };
}

/**
 * The daily job (07:30 Europe/Rome): deadlines, digests, weekly export, weekly
 * cleanup of orphan uploads, and a pass of the email queue. Its queries are also what keeps a free Supabase
 * project from being paused for inactivity.
 */
export async function runDaily(
  admin: SupabaseClient,
  now: Date = new Date(),
  options: { forceBackup?: boolean; forceCleanup?: boolean } = {},
): Promise<DailyReport> {
  const dueSoon = await step(() => notifyDueSoon(admin, now));
  const digest = await step(() => sendDigests(admin, now));
  const backup = await step(() => weeklyBackup(admin, now, options.forceBackup ?? false));
  const cleanup = await step(() => cleanOrphanUploads(admin, now, options.forceCleanup ?? false));
  const emailQueue = await step(async () => ({ report: await processEmailQueue(admin, now) }));
  return { date: romeTime(now).date, dueSoon, digest, backup, cleanup, emailQueue };
}

/**
 * Marks the day as done so a second invocation (Vercel may deliver a cron
 * event twice) does not send the digests again. The marker is a small object
 * in the backups bucket: creating it fails if it exists already.
 */
export async function claimDailyRun(admin: SupabaseClient, date: string): Promise<boolean> {
  const { error } = await admin.storage
    .from(BACKUPS_BUCKET)
    .upload(`runs/daily-${date}.json`, JSON.stringify({ started_at: new Date().toISOString() }), {
      contentType: "application/json",
      upsert: false,
    });
  return !error;
}

/** Stores the report of the run next to its marker, for whoever needs to check what happened. */
export async function saveDailyReport(admin: SupabaseClient, report: DailyReport): Promise<void> {
  await admin.storage.from(BACKUPS_BUCKET).upload(`runs/daily-${report.date}.json`, JSON.stringify(report, null, 2), {
    contentType: "application/json",
    upsert: true,
  });
}
