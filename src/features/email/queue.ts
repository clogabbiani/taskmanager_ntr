/**
 * Which notifications get an email, and when (CLAUDE.md §5.4, ADR-009). Pure:
 * the job loads the candidates, this decides, the database locks.
 */
import { PREF_OF_KIND, type NotificationKind, type NotificationPrefs } from "@/features/notifications/model";

/** A notification waits this long before its email: read in the meantime, no email. */
export const EMAIL_DELAY_MS = 2 * 60_000;

/** Older than this, a notification is no longer worth an email (the job was down). */
export const EMAIL_MAX_AGE_MS = 48 * 60 * 60_000;

/** Notifications handled by one run. */
export const EMAIL_BATCH_SIZE = 50;

export type QueueCandidate = {
  id: string;
  kind: NotificationKind;
  user_id: string;
  created_at: string;
  read_at: string | null;
  emailed_at: string | null;
};

/** Oldest and newest creation time a run looks at (skipReason applies the wait, kind by kind). */
export function emailWindow(now: Date): { from: string; to: string } {
  return { from: new Date(now.getTime() - EMAIL_MAX_AGE_MS).toISOString(), to: now.toISOString() };
}

export type SkipReason = "too_recent" | "too_old" | "read" | "already_emailed" | "preference_off";

/**
 * Kinds sent without the two-minute wait. The wait exists so that who is in
 * the app and reads a notification gets no email; a deadline reminder is
 * created by the morning job itself, nobody is reacting to it.
 */
export const IMMEDIATE_KINDS: ReadonlySet<NotificationKind> = new Set(["due_soon"]);

/** Why a notification gets no email now, or null when it is due. */
export function skipReason(
  candidate: QueueCandidate,
  prefs: Pick<NotificationPrefs, "email_on_mention" | "email_on_assign" | "email_on_comment"> | undefined,
  now: Date,
): SkipReason | null {
  if (candidate.emailed_at) return "already_emailed";
  if (candidate.read_at) return "read";
  const age = now.getTime() - new Date(candidate.created_at).getTime();
  if (!(age >= (IMMEDIATE_KINDS.has(candidate.kind) ? 0 : EMAIL_DELAY_MS))) return "too_recent";
  if (age > EMAIL_MAX_AGE_MS) return "too_old";
  // No row yet means the defaults: every email on.
  if (prefs && !prefs[PREF_OF_KIND[candidate.kind]]) return "preference_off";
  return null;
}

/** The candidates due for an email now, oldest first, at most one batch. */
export function selectForEmail<T extends QueueCandidate>(
  candidates: readonly T[],
  prefsByUser: ReadonlyMap<
    string,
    Pick<NotificationPrefs, "email_on_mention" | "email_on_assign" | "email_on_comment">
  >,
  now: Date,
  limit = EMAIL_BATCH_SIZE,
): T[] {
  return candidates
    .filter((c) => skipReason(c, prefsByUser.get(c.user_id), now) === null)
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
    .slice(0, limit);
}

/** What was claimed in this run: only these may be sent (the lock of ADR-009). */
export function claimed<T extends { id: string }>(selected: readonly T[], claimedIds: readonly string[]): T[] {
  const ids = new Set(claimedIds);
  return selected.filter((s) => ids.has(s.id));
}
