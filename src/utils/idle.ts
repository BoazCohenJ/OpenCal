import { startTransition, useEffect, useState } from 'react';

/** Runs `task` once the JS thread is idle, `delay` ms from now at the earliest. Returns a cancel function. */
export function whenIdle(task: () => void, delay = 0, timeout?: number): () => void {
  if (typeof requestIdleCallback !== 'function') {
    const id = setTimeout(task, delay || 50);
    return () => clearTimeout(id);
  }
  let idle: number | undefined;
  const wait = () => {
    idle = requestIdleCallback(task, timeout ? { timeout } : undefined);
  };
  const timer = delay ? setTimeout(wait, delay) : undefined;
  if (!delay) wait();
  return () => {
    clearTimeout(timer);
    if (idle !== undefined) cancelIdleCallback(idle);
  };
}

/**
 * Counts from 0 to `count`, one step each time the JS thread is idle. A long screen draws what fits
 * on it at 0 and adds the parts further down one by one, so it opens at once and taps are never kept waiting.
 */
export function useStages(count: number): number {
  const [stage, setStage] = useState(0);
  useEffect(() => {
    if (stage >= count) return;
    return whenIdle(() => startTransition(() => setStage(stage + 1)), 0, 200);
  }, [stage, count]);
  return stage;
}
