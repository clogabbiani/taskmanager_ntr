import { z } from "zod";

export const NOTIFICATION_KINDS = ["mention", "assigned", "comment", "status_changed", "due_soon"] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** A notification with what is needed to show it and to open its issue. */
export type NotificationRow = {
  id: string;
  kind: NotificationKind;
  issue_id: string | null;
  comment_id: string | null;
  actor_id: string | null;
  read_at: string | null;
  created_at: string;
  /** Null when the issue is gone or no longer readable by the user. */
  issue: { number: number; title: string; project_key: string } | null;
};

export const NOTIFICATION_FILTERS = ["all", "unread", "read"] as const;
export type NotificationFilter = (typeof NOTIFICATION_FILTERS)[number];

export const EMAIL_DIGESTS = ["off", "daily"] as const;
export type EmailDigest = (typeof EMAIL_DIGESTS)[number];

export type NotificationPrefs = {
  email_on_mention: boolean;
  email_on_assign: boolean;
  email_on_comment: boolean;
  email_digest: EmailDigest;
};

/** Defaults of CLAUDE.md §3.4 (same as the table defaults). */
export const DEFAULT_PREFS: NotificationPrefs = {
  email_on_mention: true,
  email_on_assign: true,
  email_on_comment: true,
  email_digest: "off",
};

export const prefsSchema = z.object({
  email_on_mention: z.boolean(),
  email_on_assign: z.boolean(),
  email_on_comment: z.boolean(),
  email_digest: z.enum(EMAIL_DIGESTS),
});

/**
 * Which preference rules the email of each kind (the table of CLAUDE.md §3.4
 * has three switches for five kinds): a status change is activity on an issue
 * one follows, like a comment; a deadline concerns one's own assignments.
 */
export const PREF_OF_KIND: Record<NotificationKind, keyof Omit<NotificationPrefs, "email_digest">> = {
  mention: "email_on_mention",
  assigned: "email_on_assign",
  due_soon: "email_on_assign",
  comment: "email_on_comment",
  status_changed: "email_on_comment",
};

/** "DEMO-12", or null when the issue cannot be shown. */
export const issueKeyOf = (n: Pick<NotificationRow, "issue">) =>
  n.issue ? `${n.issue.project_key}-${n.issue.number}` : null;

/** Address of the issue a notification is about. */
export function notificationHref(n: Pick<NotificationRow, "issue">): string | null {
  const key = issueKeyOf(n);
  return key && n.issue ? `/p/${n.issue.project_key}/issues/${key}` : null;
}
