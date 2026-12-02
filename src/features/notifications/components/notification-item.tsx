"use client";

import { ArrowRightLeft, AtSign, Clock, MessageSquare, UserPlus } from "lucide-react";
import { it } from "@/i18n/it";
import { formatDateTime, formatRelative } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { describeNotification } from "../format";
import { notificationHref, type NotificationKind, type NotificationRow } from "../model";

const ICONS: Record<NotificationKind, typeof AtSign> = {
  mention: AtSign,
  assigned: UserPlus,
  comment: MessageSquare,
  status_changed: ArrowRightLeft,
  due_soon: Clock,
};

/** One notification: icon for its kind, sentence, issue title, relative date; a dot while unread. */
export function NotificationItem({
  notification,
  actorName,
  onOpen,
}: {
  notification: NotificationRow;
  actorName: string | undefined;
  onOpen: (notification: NotificationRow) => void;
}) {
  const Icon = ICONS[notification.kind];
  const unread = !notification.read_at;
  const reachable = notificationHref(notification) !== null;
  return (
    <button
      type="button"
      data-testid="notification"
      data-unread={unread}
      disabled={!reachable && !unread}
      onClick={() => onOpen(notification)}
      className={cn(
        "hover:bg-accent focus-visible:ring-ring flex w-full items-start gap-2.5 rounded-md p-2 text-left text-sm outline-none focus-visible:ring-2 disabled:cursor-default disabled:hover:bg-transparent",
        unread && "bg-accent/40",
      )}
    >
      <span className="bg-muted text-muted-foreground mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full">
        <Icon className="size-3.5" aria-hidden="true" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={cn("break-words", unread && "font-medium")}>
          {describeNotification(notification, actorName)}
        </span>
        {notification.issue ? (
          <span className="text-muted-foreground truncate text-xs">{notification.issue.title}</span>
        ) : null}
        <time
          dateTime={notification.created_at}
          title={formatDateTime(notification.created_at)}
          className="text-muted-foreground text-xs"
        >
          {formatRelative(notification.created_at)}
        </time>
      </span>
      {unread ? (
        <span className="bg-primary mt-2 size-2 shrink-0 rounded-full">
          <span className="sr-only">{it.notifications.unread}</span>
        </span>
      ) : null}
    </button>
  );
}
