"use client";

/**
 * Live updates of the open project (ADR-006): Supabase Realtime
 * `postgres_changes` on issues, issue_assignees, issue_labels and statuses
 * refresh the TanStack Query cache, so a change made in another browser shows
 * up without reloading. RLS applies to the events as to any query.
 */
import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { IssueRow } from "@/features/issues/model";
import { queryKeys } from "@/features/issues/queries";
import { useSupabase } from "@/lib/supabase/use-supabase";
import { createRefreshScheduler } from "./scheduler";

/** At most one refetch every 500 ms, however many events arrive. */
export const REFRESH_INTERVAL = 500;

type Change = { new: Record<string, unknown> | null; old: Record<string, unknown> | null };

export function useProjectRealtime(projectId: string) {
  const supabase = useSupabase();
  const qc = useQueryClient();

  useEffect(() => {
    const scheduler = createRefreshScheduler<"issues" | "statuses">({
      interval: REFRESH_INTERVAL,
      isBusy: () => qc.isMutating() > 0,
      run: (topics) => {
        if (topics.includes("issues")) {
          void qc.invalidateQueries({ queryKey: ["issues"] });
          void qc.invalidateQueries({ queryKey: ["issue"] });
        }
        if (topics.includes("statuses")) void qc.invalidateQueries({ queryKey: queryKeys.statuses(projectId) });
      },
    });

    /** True when the issue is one of those loaded for this project. */
    const isLoaded = (issueId: unknown) =>
      typeof issueId === "string" &&
      qc
        .getQueriesData<IssueRow[]>({ queryKey: ["issues", "project", projectId] })
        .some(([, rows]) => rows?.some((row) => row.id === issueId));

    const onIssue = () => scheduler.notify("issues");
    // Assignees and labels have no project column to filter on: keep the events of loaded issues.
    const onRelation = (change: Change) => {
      if (isLoaded(change.new?.issue_id ?? change.old?.issue_id)) scheduler.notify("issues");
    };
    // DELETE events cannot be filtered server-side and carry only the primary key.
    const onIssueDelete = (change: Change) => {
      if (isLoaded(change.old?.id)) scheduler.notify("issues");
    };

    let wasDown = false;
    const filter = `project_id=eq.${projectId}`;
    const channel = supabase
      .channel(`project:${projectId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "issues", filter }, onIssue)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "issues", filter }, onIssue)
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "issues" }, onIssueDelete)
      .on("postgres_changes", { event: "*", schema: "public", table: "issue_assignees" }, onRelation)
      .on("postgres_changes", { event: "*", schema: "public", table: "issue_labels" }, onRelation)
      .on("postgres_changes", { event: "*", schema: "public", table: "statuses", filter }, () =>
        scheduler.notify("statuses"),
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          // Back after a drop: events were missed, catch up once.
          if (wasDown) {
            scheduler.notify("issues");
            scheduler.notify("statuses");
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
  }, [supabase, qc, projectId]);
}
