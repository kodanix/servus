import { t } from "../i18n";
export type ResourceSnapshot<T> = {
  data: T;
  error: string | null;
  loading: boolean;
};

/** One request and polling clock per resource, shared by every mounted consumer. */
export function createResource<T>(
  load: (signal: AbortSignal) => Promise<T>,
  initial: T,
  interval: number,
  watch?: (invalidate: () => void) => () => void,
) {
  let snapshot: ResourceSnapshot<T> = {
    data: initial,
    error: null,
    loading: false,
  };
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setInterval> | undefined;
  let releaseTimer: ReturnType<typeof setTimeout> | undefined;
  let controller: AbortController | undefined;
  let pending: Promise<T> | undefined;
  let epoch = 0;
  let started = false;
  let unsubscribe: (() => void) | undefined;
  let dirty = false;

  function publish(next: ResourceSnapshot<T>) {
    snapshot = next;
    listeners.forEach((listener) => listener());
  }
  function cancelPending() {
    epoch += 1;
    controller?.abort();
    controller = undefined;
    pending = undefined;
  }
  function replace(data: T) {
    cancelPending();
    publish({ data, error: null, loading: false });
  }
  function refresh(): Promise<T> {
    if (pending) return pending;
    const requestEpoch = epoch;
    const request = new AbortController();
    controller = request;
    publish({ ...snapshot, loading: true });
    const promise = load(request.signal)
      .then((data) => {
        if (requestEpoch === epoch && !request.signal.aborted) {
          publish({ data, error: null, loading: false });
        }
        return data;
      })
      .catch((cause: unknown) => {
        if (requestEpoch === epoch && !request.signal.aborted) {
          publish({
            ...snapshot,
            loading: false,
            error:
              cause instanceof Error ? cause.message : t("Could not refresh."),
          });
        }
        throw cause;
      })
      .finally(() => {
        if (pending === promise) {
          pending = undefined;
          controller = undefined;
          if (dirty && listeners.size) {
            dirty = false;
            void refresh().catch(() => {});
          }
        }
      });
    pending = promise;
    return promise;
  }
  const poll = () => {
    if (!document.hidden) void refresh().catch(() => {});
  };
  function subscribe(listener: () => void) {
    clearTimeout(releaseTimer);
    listeners.add(listener);
    if (!started) {
      started = true;
      poll();
      if (interval > 0) timer = setInterval(poll, interval);
      unsubscribe = watch?.(() => {
        if (pending) dirty = true;
        else poll();
      });
      document.addEventListener("visibilitychange", poll);
    }
    return () => {
      listeners.delete(listener);
      if (!listeners.size) {
        // StrictMode remounts can reclaim the same request before this deferred release.
        releaseTimer = setTimeout(() => {
          if (listeners.size) return;
          clearInterval(timer);
          timer = undefined;
          started = false;
          unsubscribe?.();
          unsubscribe = undefined;
          dirty = false;
          document.removeEventListener("visibilitychange", poll);
          cancelPending();
          snapshot = { ...snapshot, loading: false };
        }, 0);
      }
    };
  }
  return {
    subscribe,
    getSnapshot: () => snapshot,
    refresh,
    replace,
    cancelPending,
  };
}
