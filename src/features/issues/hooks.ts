"use client";

import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useApp } from "@/components/app-shell/app-context";
import { t } from "@/i18n/format";
import { it } from "@/i18n/it";
import type { ActionResult, ErrorCode } from "@/lib/action";
import { useSupabase } from "@/lib/supabase/use-supabase";
import { createIssue, updateIssue } from "./actions";
import type { CreateIssueInput, IssuePatch, IssueRow } from "./model";
import {
  fetchCollaboratorNames,
  fetchIssueByKey,
  fetchLabels,
  fetchMembers,
  fetchStatuses,
  queryKeys,
} from "./queries";

export class ActionError extends Error {
  constructor(public code: ErrorCode) {
    super(code);
  }
}

/** Unwraps an action result for TanStack Query (throws ActionError on failure). */
export async function unwrap<T>(result: Promise<ActionResult<T>>): Promise<T> {
  const r = await result;
  if (!r.ok) throw new ActionError(r.error);
  return r.data;
}

export function errorMessage(error: unknown): string {
  return error instanceof ActionError ? it.errors[error.code] : it.errors.generic;
}

export function toastError(error: unknown) {
  toast.error(errorMessage(error));
}

/** Refetches every issue-derived query (lists, details, children, links, activity). */
export function invalidateIssues(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: ["issues"] });
  void qc.invalidateQueries({ queryKey: ["issue"] });
  void qc.invalidateQueries({ queryKey: ["search"] });
}

/** Fields an optimistic update may touch: the editable ones plus the rank. */
export type CachePatch = IssuePatch & { rank?: string | null };

function applyPatch(row: IssueRow, patch: CachePatch): IssueRow {
  const next = { ...row, ...patch } as IssueRow;
  if (patch.progress !== undefined && row.type !== "epic") next.computed_progress = patch.progress;
  return next;
}

/** Applies a patch to every cached copy of an issue; returns a rollback. */
export function patchCaches(qc: QueryClient, id: string, patch: CachePatch) {
  const snapshots: [readonly unknown[], unknown][] = [];
  for (const [key, data] of qc.getQueriesData<unknown>({ queryKey: ["issues"] })) {
    if (!Array.isArray(data)) continue;
    snapshots.push([key, data]);
    qc.setQueryData(
      key,
      (data as IssueRow[]).map((r) => (r.id === id ? applyPatch(r, patch) : r)),
    );
  }
  for (const [key, data] of qc.getQueriesData<unknown>({ queryKey: ["issue"] })) {
    if (!data || Array.isArray(data) || (data as { id?: string }).id !== id) continue;
    snapshots.push([key, data]);
    qc.setQueryData(key, applyPatch(data as IssueRow, patch));
  }
  return () => snapshots.forEach(([key, data]) => qc.setQueryData(key, data));
}

/** Inline edit with optimistic update and error toast. */
export function useUpdateIssue() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: IssuePatch }) => unwrap(updateIssue(id, patch)),
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: ["issues"] });
      await qc.cancelQueries({ queryKey: ["issue"] });
      return { rollback: patchCaches(qc, id, patch) };
    },
    onError: (error, _vars, context) => {
      context?.rollback();
      toastError(error);
    },
    onSettled: () => invalidateIssues(qc),
  });
}

/**
 * Like useUpdateIssue, but the cache is patched synchronously, before the
 * mutation starts: for drag & drop, where the element must not snap back to
 * its old place for a frame. Returns a function, not a mutation.
 */
export function useUpdateIssueNow() {
  const qc = useQueryClient();
  const mutation = useMutation({
    mutationFn: (v: { id: string; patch: IssuePatch; rollback: () => void }) => unwrap(updateIssue(v.id, v.patch)),
    onError: (error, v) => {
      v.rollback();
      toastError(error);
    },
    onSettled: () => invalidateIssues(qc),
  });
  return (id: string, patch: IssuePatch) => {
    void qc.cancelQueries({ queryKey: ["issues"] });
    void qc.cancelQueries({ queryKey: ["issue"] });
    mutation.mutate({ id, patch, rollback: patchCaches(qc, id, patch) });
  };
}

/**
 * Creates an issue and then sets extra fields on it (a due date from the
 * calendar, the column value from the board). Resolves with the new key.
 */
export function useCreateIssueWith() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ input, patch }: { input: CreateIssueInput; patch?: IssuePatch }) => {
      const created = await unwrap(createIssue(input));
      if (patch && Object.keys(patch).length > 0) await unwrap(updateIssue(created.id, patch));
      return created;
    },
    onSuccess: ({ key }) => toast.success(t(it.quickCreate.created, { key })),
    onError: toastError,
    onSettled: () => invalidateIssues(qc),
  });
}

export function useIssue(projectKey: string, number: number) {
  const supabase = useSupabase();
  return useQuery({
    queryKey: queryKeys.issue(projectKey, number),
    queryFn: () => fetchIssueByKey(supabase, projectKey, number),
  });
}

export function useStatuses(projectId: string | undefined) {
  const supabase = useSupabase();
  return useQuery({
    queryKey: queryKeys.statuses(projectId ?? ""),
    queryFn: () => fetchStatuses(supabase, projectId!),
    enabled: Boolean(projectId),
    staleTime: 5 * 60_000,
  });
}

export function useMembers() {
  const supabase = useSupabase();
  const { member } = useApp();
  return useQuery({
    queryKey: queryKeys.members(member.workspaceId),
    queryFn: () => fetchMembers(supabase, member.workspaceId),
    staleTime: 5 * 60_000,
  });
}

export function useLabels() {
  const supabase = useSupabase();
  const { member } = useApp();
  return useQuery({
    queryKey: queryKeys.labels(member.workspaceId),
    queryFn: () => fetchLabels(supabase, member.workspaceId),
    staleTime: 60_000,
  });
}

export function useCollaboratorNames() {
  const supabase = useSupabase();
  const { member } = useApp();
  return useQuery({
    queryKey: queryKeys.collaborators(member.workspaceId),
    queryFn: () => fetchCollaboratorNames(supabase, member.workspaceId),
    staleTime: 60_000,
  });
}
