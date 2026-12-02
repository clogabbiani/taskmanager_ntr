/**
 * What an email says (CLAUDE.md §5.4): subject `[TASKME] DEMO-12: titolo`,
 * who did what, an excerpt, the link to the issue, the link to the preferences.
 * Pure text building; templates.tsx lays it out, render.ts produces HTML + text.
 */
import { describeNotification } from "@/features/notifications/format";
import type { NotificationKind } from "@/features/notifications/model";
import { t } from "@/i18n/format";
import { it } from "@/i18n/it";
import { formatDate } from "@/lib/dates";

export const EXCERPT_LENGTH = 280;

export type EmailIssue = {
  key: string;
  number: number;
  project_key: string;
  title: string;
  status_name: string | null;
  due_date: string | null;
};

export type EmailNotification = {
  id: string;
  kind: NotificationKind;
  recipient: { email: string; name: string };
  actorName: string | null;
  issue: EmailIssue | null;
  /** Plain text of the comment the notification is about, if any. */
  commentText: string | null;
};

export type EmailContent = {
  subject: string;
  greeting: string;
  /** "Edoardo ti ha menzionato in DEMO-12". */
  headline: string;
  intro: string;
  excerpt: { by: string; text: string } | null;
  action: { label: string; url: string };
  footer: { why: string; prefsLabel: string; prefsUrl: string };
};

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name.trim();

/** Collapses white space and cuts at a word boundary. */
export function excerpt(text: string | null | undefined, max = EXCERPT_LENGTH): string | null {
  const clean = (text ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return null;
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export const issueUrl = (appUrl: string, issue: Pick<EmailIssue, "project_key" | "key">) =>
  `${appUrl}/p/${issue.project_key}/issues/${issue.key}`;

export const prefsUrl = (appUrl: string) => `${appUrl}/settings/profile`;

export function subjectOf(issue: Pick<EmailIssue, "key" | "title"> | null): string {
  const prefix = it.email.subjectPrefix;
  if (!issue) return t(it.email.subjectNoIssue, { prefix });
  // A subject is one line: titles are free text.
  const title = issue.title.replace(/\s+/g, " ").trim();
  return t(it.email.subject, { prefix, key: issue.key, title });
}

function introOf(n: EmailNotification): string {
  const intro = it.email.intro;
  switch (n.kind) {
    case "mention":
      return n.commentText ? intro.mention : intro.mentionDescription;
    case "status_changed":
      return n.issue?.status_name ? t(intro.status_changedTo, { status: n.issue.status_name }) : intro.status_changed;
    case "due_soon":
      return n.issue?.due_date ? t(intro.due_soonOn, { date: formatDate(n.issue.due_date) }) : intro.due_soon;
    default:
      return intro[n.kind];
  }
}

export function notificationEmailContent(n: EmailNotification, appUrl: string): EmailContent {
  const issue = n.issue;
  const text = n.kind === "mention" || n.kind === "comment" ? excerpt(n.commentText) : null;
  return {
    subject: subjectOf(issue),
    greeting: t(it.email.greeting, { name: firstName(n.recipient.name) }),
    headline: describeNotification(
      {
        kind: n.kind,
        issue: issue ? { number: issue.number, title: issue.title, project_key: issue.project_key } : null,
      },
      n.actorName,
    ),
    intro: introOf(n),
    excerpt: text
      ? { by: t(it.email.excerptBy, { actor: n.actorName?.trim() || it.notifications.someone }), text }
      : null,
    action: issue
      ? { label: t(it.email.open, { key: issue.key }), url: issueUrl(appUrl, issue) }
      : { label: it.email.openApp, url: appUrl },
    footer: { why: it.email.footerWhy, prefsLabel: it.email.footerPrefs, prefsUrl: prefsUrl(appUrl) },
  };
}

/** Most notifications a digest lists one by one. */
export const DIGEST_LIST_SIZE = 20;

export type DigestContent = {
  subject: string;
  greeting: string;
  intro: string;
  items: { headline: string; title: string | null; url: string | null }[];
  more: string | null;
  action: { label: string; url: string };
  footer: EmailContent["footer"];
};

export function digestEmailContent(
  recipient: { email: string; name: string },
  notifications: readonly Pick<EmailNotification, "kind" | "actorName" | "issue">[],
  appUrl: string,
): DigestContent {
  const prefix = it.email.subjectPrefix;
  const total = notifications.length;
  const listed = notifications.slice(0, DIGEST_LIST_SIZE);
  return {
    subject: total === 1 ? t(it.email.digest.subjectOne, { prefix }) : t(it.email.digest.subject, { prefix, n: total }),
    greeting: t(it.email.greeting, { name: firstName(recipient.name) }),
    intro: it.email.digest.intro,
    items: listed.map((n) => ({
      headline: describeNotification(
        {
          kind: n.kind,
          issue: n.issue ? { number: n.issue.number, title: n.issue.title, project_key: n.issue.project_key } : null,
        },
        n.actorName,
      ),
      title: n.issue?.title ?? null,
      url: n.issue ? issueUrl(appUrl, n.issue) : null,
    })),
    more: total > listed.length ? t(it.email.digest.more, { n: total - listed.length }) : null,
    action: { label: it.email.digest.openAll, url: `${appUrl}/notifications` },
    footer: { why: it.email.footerWhy, prefsLabel: it.email.footerPrefs, prefsUrl: prefsUrl(appUrl) },
  };
}
