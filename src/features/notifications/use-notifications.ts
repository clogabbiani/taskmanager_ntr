"use client";

import { useCallback, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp } from "@/components/app-shell/app-context";
import { toastError, unwrap } from "@/features/issues/hooks";
import { createRefreshScheduler } from "@/features/realtime/scheduler";
import { REFRESH_INTERVAL } from "@/features/realtime/use-project-realtime";
import { useSupabase } from "@/lib/supabase/use-supabase";
import { markAllNotificationsRead, markNotificationRead } from "./actions";
import { notificationHref, type NotificationRow } from "./model";
import { fetchNotifications, fetchUnreadCount, notificationKeys } from "./queries";

/** How many notifications the bell lists. */
export const BELL_SIZE = 12;

export function useUnreadCount() {
  const supabase = useSupabase();
  return useQuery({
    queryKey: notificationKeys.unread(),
    queryFn: () => fetchUnreadCount(supabase),
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });
}

export function useLatestNotifications(enabled: boolean) {
  const supabase = useSupabase();
  return useQuery({
    queryKey: notificationKeys.latest(),
    queryFn: () => fetchNotifications(supabase, { limit: BELL_SIZE }),
    enabled,
  });
}

/**
 * Live counter (CLAUDE.md §5.4): Realtime on the user's own notifications. The
 * filter is `user_id`, and RLS shows a user only their rows anyway.
 */
export function useNotificationsRealtime() {
  const supabase = useSupabase();
  const qc = useQueryClient();
  const { member } = useApp();

  useEffect(() => {
    const scheduler = createRefreshScheduler<"notifications">({
      interval: REFRESH_INTERVAL,
      isBusy: () => false,
      run: () => void qc.invalidateQueries({ queryKey: notificationKeys.all }),
    });
    let wasDown = false;
    const filter = `user_id=eq.${member.id}`;
    const onChange = () => scheduler.notify("notifications");
    const channel = supabase
      .channel(`notifications:${member.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter }, onChange)
      // Read elsewhere (another tab, the phone): the counter follows.
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "notifications", filter }, onChange)
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          if (wasDown) onChange();
          wasDown = false;
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          wasDown = true;
        }
      });
    return () => {
      scheduler.cancel();
      void supabase.removeChannel(channel);
    };
  }, [supabase, qc, member.id]);
}

/** Opens the issue of a notification and marks it read. */
export function useOpenNotification(onOpened?: () => void) {
  const router = useRouter();
  const qc = useQueryClient();
  return useCallback(
    (notification: NotificationRow) => {
      if (!notification.read_at) {
        // Optimistic: the dot and the counter change at once.
        qc.setQueryData<number>(notificationKeys.unread(), (n) => Math.max(0, (n ?? 1) - 1));
        void markNotificationRead(notification.id).finally(
          () => void qc.invalidateQueries({ queryKey: notificationKeys.all }),
        );
      }
      const href = notificationHref(notification);
      if (href) router.push(href);
      onOpened?.();
    },
    [router, qc, onOpened],
  );
}

export function useMarkAllRead(onDone?: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(markAllNotificationsRead()),
    onMutate: () => qc.setQueryData<number>(notificationKeys.unread(), 0),
    onSuccess: onDone,
    onError: toastError,
    onSettled: () => void qc.invalidateQueries({ queryKey: notificationKeys.all }),
  });
}
