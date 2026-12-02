"use client";

/** Full list of the user's notifications: filter read / unread, loaded a page at a time. */
import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useMembers } from "@/features/issues/hooks";
import { it } from "@/i18n/it";
import { EMPTY } from "@/lib/empty";
import { useSupabase } from "@/lib/supabase/use-supabase";
import { NOTIFICATION_FILTERS, type NotificationFilter } from "../model";
import { fetchNotifications, notificationKeys, NOTIFICATIONS_PAGE_SIZE } from "../queries";
import { useMarkAllRead, useOpenNotification, useUnreadCount } from "../use-notifications";
import { NotificationItem } from "./notification-item";

const EMPTY_TEXT: Record<NotificationFilter, string> = {
  all: it.notifications.empty,
  unread: it.notifications.emptyUnread,
  read: it.notifications.emptyRead,
};

export function NotificationsPage() {
  const supabase = useSupabase();
  const [filter, setFilter] = useState<NotificationFilter>("all");
  const { data: unread = 0 } = useUnreadCount();
  const { data: members = EMPTY } = useMembers();
  const openNotification = useOpenNotification();
  const markAll = useMarkAllRead();

  const query = useInfiniteQuery({
    queryKey: notificationKeys.list(filter),
    queryFn: ({ pageParam }) => fetchNotifications(supabase, { filter, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) =>
      last.length < NOTIFICATIONS_PAGE_SIZE ? undefined : pages.length * NOTIFICATIONS_PAGE_SIZE,
  });
  const notifications = query.data?.pages.flat() ?? EMPTY;

  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col gap-4" aria-labelledby="notifications-title">
      <header className="flex flex-wrap items-center gap-2">
        <h1 id="notifications-title" className="flex-1 text-2xl font-semibold">
          {it.notifications.title}
        </h1>
        <Button
          variant="outline"
          size="sm"
          disabled={unread === 0 || markAll.isPending}
          onClick={() => markAll.mutate()}
        >
          {it.notifications.markAll}
        </Button>
      </header>

      <Tabs value={filter} onValueChange={(value) => setFilter(value as NotificationFilter)}>
        <TabsList aria-label={it.notifications.filterLabel}>
          {NOTIFICATION_FILTERS.map((value) => (
            <TabsTrigger key={value} value={value}>
              {it.notifications.filters[value]}
              {value === "unread" && unread > 0 ? (
                <span className="text-muted-foreground ml-1 tabular-nums">{unread}</span>
              ) : null}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {query.isLoading ? (
        <p className="text-muted-foreground text-sm">{it.notifications.loading}</p>
      ) : notifications.length === 0 ? (
        <p className="text-muted-foreground text-sm">{EMPTY_TEXT[filter]}</p>
      ) : (
        <ul className="flex flex-col gap-0.5" data-testid="notification-list">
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

      {query.hasNextPage ? (
        <Button
          variant="outline"
          className="self-center"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {query.isFetchingNextPage ? it.notifications.loading : it.notifications.loadMore}
        </Button>
      ) : null}
    </section>
  );
}
