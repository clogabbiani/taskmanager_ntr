/**
 * Refresh scheduler for Realtime events (ADR-006): a burst of events becomes at
 * most one refresh every `interval` ms, and nothing is refreshed while local
 * mutations are in flight (their own completion refetches). Pure, no React.
 */
export type RefreshScheduler<K extends string> = {
  /** Asks for a refresh of the given topic. */
  notify: (topic: K) => void;
  /** Drops what is pending (unmount). */
  cancel: () => void;
};

export function createRefreshScheduler<K extends string>({
  interval,
  isBusy,
  run,
  now = () => Date.now(),
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
}: {
  interval: number;
  /** True while a local mutation is running: its events must not cause a refetch (no flicker). */
  isBusy: () => boolean;
  run: (topics: K[]) => void;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
}): RefreshScheduler<K> {
  const pending = new Set<K>();
  let timer: unknown = null;
  let lastRun = -Infinity;

  const fire = () => {
    timer = null;
    const topics = [...pending];
    pending.clear();
    if (topics.length === 0 || isBusy()) return;
    lastRun = now();
    run(topics);
  };

  return {
    notify(topic) {
      // Events echoing a mutation in flight are ignored: the mutation refetches when it settles.
      if (isBusy()) return;
      pending.add(topic);
      if (timer !== null) return;
      timer = setTimer(fire, Math.max(0, lastRun + interval - now()));
    },
    cancel() {
      if (timer !== null) clearTimer(timer);
      timer = null;
      pending.clear();
    },
  };
}
