import { useCallback, useLayoutEffect, useRef } from "react";

/** Stable identity with current behavior, for memoized rows in changing lists. */
export function useCurrentCallback(callback?: () => void) {
  const current = useRef(callback);
  useLayoutEffect(() => {
    current.current = callback;
  });
  return useCallback(() => current.current?.(), []);
}
