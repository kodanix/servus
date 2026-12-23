import { useCallback, useLayoutEffect, useRef } from "react";

/** Stable identity with current behavior, for memoized rows in changing lists. */
export function useCurrentCallback<Args extends unknown[]>(
  callback?: (...args: Args) => void,
) {
  const current = useRef(callback);
  useLayoutEffect(() => {
    current.current = callback;
  });
  return useCallback((...args: Args) => current.current?.(...args), []);
}
