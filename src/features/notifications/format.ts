/**
 * Italian sentence of a notification ("Edoardo ti ha menzionato in DEMO-12").
 * Pure: used by the bell, the notifications page and the emails.
 */
import { t } from "@/i18n/format";
import { it } from "@/i18n/it";
import { issueKeyOf, type NotificationKind, type NotificationRow } from "./model";

export function describeNotification(
  notification: Pick<NotificationRow, "kind" | "issue">,
  actorName: string | null | undefined,
): string {
  const actor = actorName?.trim() || it.notifications.someone;
  const key = issueKeyOf(notification) ?? it.notifications.unknownIssue;
  const messages: Record<NotificationKind, string> = it.notifications.messages;
  return t(messages[notification.kind], { actor, key });
}

/** "99+" above two digits; empty when there is nothing to count. */
export function badgeCount(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return "";
  return count > 99 ? "99+" : String(Math.floor(count));
}
