"use client";

/**
 * Bell in the top bar (CLAUDE.md §5.4): counter of unread notifications kept
 * live through Realtime, the latest ones in a popover, "mark all as read" and
 * a link to the full list.
 */
import { useState } from "react";
import Link from "next/link";
import { Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useMembers } from "@/features/issues/hooks";
import { t } from "@/i18n/format";
import { it } from "@/i18n/it";
import { EMPTY } from "@/lib/empty";
import { badgeCount } from "../format";
import {
  useLatestNotifications,
  useMarkAllRead,
  useNotificationsRealtime,
  useOpenNotification,
  useUnreadCount,
} from "../use-notifications";
import { NotificationItem } from "./notification-item";

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const { data: unread = 0 } = useUnreadCount();
  const { data: notifications = EMPTY, isLoading } = useLatestNotifications(open);
  const { data: members = EMPTY } = useMembers();
  useNotificationsRealtime();
  const openNotification = useOpenNotification(() => setOpen(false));
  const markAll = useMarkAllRead();
  const badge = badgeCount(unread);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={unread > 0 ? t(it.notifications.bellUnread, { n: unread }) : it.notifications.bell}
        >
          <Bell aria-hidden="true" />
          {badge ? (
            <span
              data-testid="notification-badge"
              aria-hidden="true"
              className="bg-destructive absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] leading-none font-semibold text-white"
            >
              {badge}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-[min(24rem,calc(100vw-1.5rem))] flex-col gap-2 p-2">
        <div className="flex items-center justify-between gap-2 px-1">
          <h2 className="text-sm font-semibold">{it.notifications.title}</h2>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 text-xs"
            disabled={unread === 0 || markAll.isPending}
            onClick={() => markAll.mutate()}
          >
            {it.notifications.markAll}
          </Button>
        </div>
        <div className="max-h-[min(26rem,60dvh)] overflow-y-auto">
          {isLoading ? (
            <p className="text-muted-foreground p-2 text-sm">{it.notifications.loading}</p>
          ) : notifications.length === 0 ? (
            <p className="text-muted-foreground p-2 text-sm">{it.notifications.empty}</p>
          ) : (
            <ul className="flex flex-col gap-0.5" aria-label={it.notifications.title}>
              {notifications.map((notification) => (
                <li key={notification.id}>
                  <NotificationItem
                    notification={notification}
                    actorName={members.find((m) => m.id === notification.actor_id)?.display_name}
                    onOpen={openNotification}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
        <Button variant="outline" size="sm" asChild>
          <Link href="/notifications" onClick={() => setOpen(false)}>
            {it.notifications.seeAll}
          </Link>
        </Button>
      </PopoverContent>
    </Popover>
  );
}
