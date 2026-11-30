"use client";

import { useCallback, useEffect, useRef } from "react";

/**
 * A function whose identity never changes but always calls the latest
 * version: lets memoised children receive handlers without re-rendering.
 */
export function useStableCallback<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  });
  return useCallback((...args: A) => ref.current(...args), []);
}
