"use client";

import { useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { useMembers } from "@/features/issues/hooks";
import { EMPTY } from "@/lib/empty";
import { useSupabase } from "@/lib/supabase/use-supabase";
import type { MentionCandidate, MentionSource } from "./mention-extension";
import { commentKeys, fetchProjectReaders } from "./queries";

/**
 * People `@` proposes in a project: the workspace members that can read it
 * (everybody for an open project, its members for a private one). Returned as
 * a ref, because the editor reads it long after it was created.
 */
export function useMentionSource(projectId: string | undefined): MentionSource {
  const supabase = useSupabase();
  const { data: members = EMPTY } = useMembers();
  const { data: readers = null } = useQuery({
    queryKey: commentKeys.readers(projectId ?? ""),
    queryFn: () => fetchProjectReaders(supabase, projectId!),
    enabled: Boolean(projectId),
    staleTime: 5 * 60_000,
  });
  const source = useRef<readonly MentionCandidate[]>(EMPTY);
  source.current = readers ? members.filter((m) => readers.includes(m.id)) : members;
  return source;
}
