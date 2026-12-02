import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { appUrl } from "@/lib/server-env";
import { loadPrefs, loadUnread } from "./load";
import { emailEnabled } from "./enabled";
import { sendEmails, sendingDisabled, type DisabledReason } from "./mailer";
import { claimed, emailWindow, selectForEmail } from "./queue";
import { renderNotificationEmail } from "./render";

export type QueueReport = {
  status: "ok" | "disabled";
  /** Why nothing was sent, when disabled. */
  reason?: DisabledReason;
  /** Unread, not emailed, old enough: before preferences. */
  candidates: number;
  /** Due after preferences (at most one batch). */
  due: number;
  /** Locked by this run: the only ones it may send. */
  claimed: number;
  sent: number;
  failed: number;
  errors: string[];
};

/** Report of a run while EMAIL_ENABLED is off. */
export const EMAIL_OFF: QueueReport = {
  status: "disabled",
  reason: "email_disabled",
  candidates: 0,
  due: 0,
  claimed: 0,
  sent: 0,
  failed: 0,
  errors: [],
};

/**
 * One run of the email queue (CLAUDE.md §5.4, ADR-009): notifications older
 * than two minutes, still unread and not emailed, are locked, rendered and
 * sent. Safe to run twice at once and to run again after a failure.
 */
export async function processEmailQueue(admin: SupabaseClient, now: Date = new Date()): Promise<QueueReport> {
  // Emails switched off (Phase 2): the queue is not even read, nothing is locked or marked.
  if (!emailEnabled()) return EMAIL_OFF;
  const candidates = await loadUnread(admin, emailWindow(now), { notEmailed: true });
  const prefs = await loadPrefs(
    admin,
    candidates.map((c) => c.user_id),
  );
  const due = selectForEmail(candidates, prefs, now);
  const report: QueueReport = {
    status: "ok",
    candidates: candidates.length,
    due: due.length,
    claimed: 0,
    sent: 0,
    failed: 0,
    errors: [],
  };

  // Without Resend nothing is locked: the notifications stay in the queue.
  const disabled = sendingDisabled();
  if (disabled) return { ...report, status: "disabled", reason: disabled };
  if (due.length === 0) return report;

  // The lock: only the rows this run flips from "not emailed" to "emailed" are
  // returned. A run overlapping this one gets none of them.
  const { data: ids, error } = await admin.rpc("claim_notification_emails", { p_ids: due.map((d) => d.id) });
  if (error) throw new Error(error.message);
  const mine = claimed(due, (ids ?? []) as string[]);
  report.claimed = mine.length;
  if (mine.length === 0) return report;

  const url = appUrl();
  const messages = await Promise.all(mine.map((n) => renderNotificationEmail(n, url)));
  const result = await sendEmails(messages);
  const failed = result.outcomes.filter((o) => !o.ok);
  report.failed = failed.length;
  report.sent = mine.length - failed.length;
  report.errors = [...new Set(failed.map((o) => (o.ok ? "" : o.error)))].slice(0, 5);

  // The whole request failed (network, rate limit, Resend down): give the rows
  // back to the queue. A single refused address is not retried for ever.
  if (failed.length === mine.length) {
    await admin
      .from("notifications")
      .update({ emailed_at: null })
      .in(
        "id",
        mine.map((n) => n.id),
      );
  }
  return report;
}
