"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { reorderIssue, updateIssue } from "@/features/issues/actions";
import { invalidateIssues, patchCaches, toastError, unwrap } from "@/features/issues/hooks";
import type { IssuePatch } from "@/features/issues/model";

export type CardMove = {
  id: string;
  /** Field change of the target column (null when the card only changes position). */
  patch: IssuePatch | null;
  /** Issues that will precede and follow the card (null at the ends). */
  beforeId: string | null;
  afterId: string | null;
  /** Rank computed locally for the optimistic update; the server computes its own. */
  rank: string;
};

/**
 * Moves a card: field change plus new rank. The cache is patched synchronously
 * (before the mutation starts) so the card never snaps back to its old place;
 * a failure rolls it back with a toast.
 */
export function useMoveCard() {
  const qc = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (move: CardMove & { rollback: () => void }) => {
      if (move.patch) await unwrap(updateIssue(move.id, move.patch));
      await unwrap(reorderIssue(move.id, move.beforeId, move.afterId));
    },
    onError: (error, move) => {
      move.rollback();
      toastError(error);
    },
    onSettled: () => invalidateIssues(qc),
  });

  return (move: CardMove) => {
    void qc.cancelQueries({ queryKey: ["issues"] });
    void qc.cancelQueries({ queryKey: ["issue"] });
    const rollback = patchCaches(qc, move.id, { ...(move.patch ?? {}), rank: move.rank });
    mutation.mutate({ ...move, rollback });
  };
}
