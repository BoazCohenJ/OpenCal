import { useLayoutEffect, useRef, useState } from 'react';

/**
 * A function that never changes but always runs the `fn` of the latest render. Lets a memoized child
 * skip rendering when only its handler was made anew. For event handlers only: during a render it
 * still calls the previous one.
 */
export function useStable<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const latest = useRef(fn);
  useLayoutEffect(() => {
    latest.current = fn;
  });
  const [stable] = useState(() => (...args: A) => latest.current(...args));
  return stable;
}
