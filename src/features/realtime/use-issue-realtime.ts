"use client";

/**
 * Live comments and attachments of the open issue (ADR-006, M3): a comment
 * written by a colleague shows up without reloading. One channel per open
 * issue, filtered server-side on `issue_id`; the project channel of M2 could
 * not filter these tables (they have no project column) and would receive the
 * comments of the whole workspace. RLS applies to the events as to any query.
 */
import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { attachmentKeys } from "@/features/attachments/queries";
import type { AttachmentRow } from "@/features/attachments/model";
import { commentKeys } from "@/features/comments/queries";
import { queryKeys } from "@/features/issues/queries";
import { useSupabase } from "@/lib/supabase/use-supabase";
import { createRefreshScheduler } from "./scheduler";
import { REFRESH_INTERVAL } from "./use-project-realtime";

type Change = { old: Record<string, unknown> | null };

export function useIssueRealtime(issueId: string | undefined) {
  const supabase = useSupabase();
  const qc = useQueryClient();

  useEffect(() => {
    if (!issueId) return;
    const scheduler = createRefreshScheduler<"comments" | "attachments">({
      interval: REFRESH_INTERVAL,
      isBusy: () => qc.isMutating() > 0,
      run: (topics) => {
        if (topics.includes("comments")) void qc.invalidateQueries({ queryKey: commentKeys.list(issueId) });
        if (topics.includes("attachments")) void qc.invalidateQueries({ queryKey: attachmentKeys.list(issueId) });
        void qc.invalidateQueries({ queryKey: queryKeys.activity(issueId) });
      },
    });

    // DELETE events cannot be filtered server-side and carry only the primary key.
    const onAttachmentDelete = (change: Change) => {
      const known = qc.getQueryData<AttachmentRow[]>(attachmentKeys.list(issueId));
      if (known?.some((a) => a.id === change.old?.id)) scheduler.notify("attachments");
    };

    let wasDown = false;
    const filter = `issue_id=eq.${issueId}`;
    const channel = supabase
      .channel(`issue:${issueId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "comments", filter }, () =>
        scheduler.notify("comments"),
      )
      // Edits and soft deletes (archived_at) are updates.
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "comments", filter }, () =>
        scheduler.notify("comments"),
      )
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "attachments", filter }, () =>
        scheduler.notify("attachments"),
      )
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "attachments", filter }, () =>
        scheduler.notify("attachments"),
      )
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "attachments" }, onAttachmentDelete)
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          // Back after a drop: events were missed, catch up once.
          if (wasDown) {
            scheduler.notify("comments");
            scheduler.notify("attachments");
          }
          wasDown = false;
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          wasDown = true;
        }
      });

    return () => {
      scheduler.cancel();
      void supabase.removeChannel(channel);
    };
  }, [supabase, qc, issueId]);
}
