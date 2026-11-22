export type Change = {
  version: number;
  reset: boolean;
  records: [string, string][];
  connected?: boolean;
};
const listeners = new Set<(change: Change) => void>();
let source: EventSource | null = null;
let pending: Change | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

export function subscribeChanges(listener: (change: Change) => void) {
  listeners.add(listener);
  if (!source) {
    source = new EventSource("/api/changes");
    source.onmessage = (event) => {
      let next: Change;
      try {
        next = JSON.parse(event.data);
      } catch {
        return;
      }
      pending = {
        ...next,
        connected: true,
        reset: next.reset || !!pending?.reset,
        records: [...(pending?.records || []), ...next.records],
      };
      if (!timer)
        timer = setTimeout(() => {
          const change = pending!;
          pending = null;
          timer = undefined;
          for (const subscriber of listeners) subscriber(change);
        }, 100);
    };
    source.onerror = () => {
      pending = null;
      clearTimeout(timer);
      timer = undefined;
      for (const subscriber of listeners)
        subscriber({ version: 0, reset: false, records: [], connected: false });
    };
    // EventSource reconnects automatically; the server sends a reset snapshot signal.
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      source?.close();
      source = null;
      pending = null;
      clearTimeout(timer);
      timer = undefined;
    }
  };
}

export function changed(change: Change, kinds: string[], id?: string) {
  return (
    change.reset ||
    change.records.some(
      ([kind, key]) => kinds.includes(kind) && (!id || key === id),
    )
  );
}
