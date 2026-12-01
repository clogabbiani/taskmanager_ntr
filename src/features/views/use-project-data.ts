"use client";

/** Issues of a project plus the lookups every view needs (table, board, timeline, calendar). */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useApp } from "@/components/app-shell/app-context";
import { useLabels, useMembers, useStatuses } from "@/features/issues/hooks";
import { fetchProjectIssues, fetchProjectLinks, queryKeys } from "@/features/issues/queries";
import { useSupabase } from "@/lib/supabase/use-supabase";
import { matchesFilters, type Filters } from "./filters";
import { EMPTY } from "@/lib/empty";

export function useProjectIssues(projectId: string, archived: boolean) {
  const supabase = useSupabase();
  return useQuery({
    queryKey: queryKeys.projectIssues(projectId, archived),
    queryFn: () => fetchProjectIssues(supabase, projectId, { archived }),
  });
}

/** `blocks` / `relates` links between issues of the project (badges, timeline arrows). */
export function useProjectLinks(projectId: string) {
  const supabase = useSupabase();
  return useQuery({
    queryKey: queryKeys.projectLinks(projectId),
    queryFn: () => fetchProjectLinks(supabase, projectId),
  });
}

export function useProjectData(projectId: string, projectKey: string, filters: Filters) {
  const { member } = useApp();
  const { data: issues = EMPTY, isLoading } = useProjectIssues(projectId, filters.archived);
  const { data: statuses = EMPTY } = useStatuses(projectId);
  const { data: members = EMPTY } = useMembers();
  const { data: labels = EMPTY } = useLabels();

  const byId = useMemo(() => new Map(issues.map((i) => [i.id, i])), [issues]);
  const statusById = useMemo(() => new Map(statuses.map((s) => [s.id, s])), [statuses]);
  const memberById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const labelById = useMemo(() => new Map(labels.map((l) => [l.id, l])), [labels]);
  const epics = useMemo(
    () =>
      issues
        .filter((i) => i.type === "epic")
        .map((e) => ({ id: e.id, key: `${projectKey}-${e.number}`, title: e.title })),
    [issues, projectKey],
  );
  const filtered = useMemo(
    () => issues.filter((i) => matchesFilters(i, filters, { me: member.id, projectKey, byId })),
    [issues, filters, member.id, projectKey, byId],
  );

  // One stable object while nothing changes: memoised cards and chips depend on it.
  return useMemo(
    () => ({ issues, filtered, byId, statuses, statusById, members, memberById, labels, labelById, epics, isLoading }),
    [issues, filtered, byId, statuses, statusById, members, memberById, labels, labelById, epics, isLoading],
  );
}

export type ProjectData = ReturnType<typeof useProjectData>;
