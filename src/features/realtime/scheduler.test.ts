import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRefreshScheduler } from "./scheduler";

describe("createRefreshScheduler", () => {
  let busy = false;
  let runs: string[][] = [];
  const make = () =>
    createRefreshScheduler<"issues" | "statuses">({
      interval: 500,
      isBusy: () => busy,
      run: (topics) => runs.push(topics),
    });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-30T10:00:00Z"));
    busy = false;
    runs = [];
  });
  afterEach(() => vi.useRealTimers());

  it("refreshes right away after a quiet period", () => {
    const s = make();
    s.notify("issues");
    vi.advanceTimersByTime(0);
    expect(runs).toEqual([["issues"]]);
  });

  it("collapses a burst into one refresh every 500 ms", () => {
    const s = make();
    s.notify("issues");
    vi.advanceTimersByTime(0);
    for (let i = 0; i < 20; i++) {
      s.notify("issues");
      vi.advanceTimersByTime(10);
    }
    expect(runs).toHaveLength(1);
    vi.advanceTimersByTime(300);
    expect(runs).toHaveLength(2);
    vi.advanceTimersByTime(2000);
    expect(runs).toHaveLength(2);
  });

  it("never refreshes more than once per interval under a steady stream", () => {
    const s = make();
    for (let t = 0; t < 3000; t += 50) {
      s.notify("issues");
      vi.advanceTimersByTime(50);
    }
    expect(runs.length).toBeGreaterThanOrEqual(5);
    expect(runs.length).toBeLessThanOrEqual(7);
  });

  it("merges the topics of the pending events", () => {
    const s = make();
    s.notify("issues");
    s.notify("statuses");
    s.notify("issues");
    vi.advanceTimersByTime(0);
    expect(runs).toEqual([["issues", "statuses"]]);
  });

  it("ignores events while a local mutation is in flight", () => {
    const s = make();
    busy = true;
    s.notify("issues");
    vi.advanceTimersByTime(1000);
    expect(runs).toEqual([]);
    busy = false;
    s.notify("issues");
    vi.advanceTimersByTime(0);
    expect(runs).toEqual([["issues"]]);
  });

  it("drops a pending refresh when a mutation starts before it fires", () => {
    const s = make();
    s.notify("issues");
    vi.advanceTimersByTime(0);
    s.notify("issues");
    busy = true;
    vi.advanceTimersByTime(600);
    expect(runs).toHaveLength(1);
  });

  it("cancels what is pending", () => {
    const s = make();
    s.notify("issues");
    s.cancel();
    vi.advanceTimersByTime(1000);
    expect(runs).toEqual([]);
  });
});
