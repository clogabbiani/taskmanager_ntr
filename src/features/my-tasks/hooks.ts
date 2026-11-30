"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useApp } from "@/components/app-shell/app-context";
import { localDay } from "@/features/timeline/geometry";
import { useSupabase } from "@/lib/supabase/use-supabase";
import { groupMyIssues, type StatusInfo } from "./buckets";
import { fetchMyIssues, fetchStatusesOf, myIssuesKey, myStatusesKey } from "./queries";

/** Issues assigned to the signed-in user plus the statuses of their projects. */
export function useMyTasks() {
  const supabase = useSupabase();
  const { member } = useApp();
  const issues = useQuery({
    queryKey: myIssuesKey(member.id),
    queryFn: () => fetchMyIssues(supabase, member.id),
    staleTime: 60_000,
  });
  const projectIds = useMemo(() => [...new Set((issues.data ?? []).map((i) => i.project_id))].sort(), [issues.data]);
  const statuses = useQuery({
    queryKey: myStatusesKey(projectIds),
    queryFn: () => fetchStatusesOf(supabase, projectIds),
    enabled: projectIds.length > 0,
    staleTime: 5 * 60_000,
  });
  const statusById = useMemo(
    () => new Map<string, StatusInfo & { color: string }>((statuses.data ?? []).map((s) => [s.id, s])),
    [statuses.data],
  );
  return {
    issues: issues.data ?? [],
    statuses: statuses.data ?? [],
    statusById,
    isLoading: issues.isLoading || (projectIds.length > 0 && statuses.isLoading),
    isError: issues.isError || statuses.isError,
  };
}

/** Overdue open issues of the user (sidebar badge). */
export function useOverdueCount(): number {
  const { issues, statusById } = useMyTasks();
  return useMemo(() => groupMyIssues(issues, statusById, localDay()).overdue.length, [issues, statusById]);
}
