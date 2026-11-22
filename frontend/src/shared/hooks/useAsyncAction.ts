import { useCallback, useRef, useState } from "react";
import { errorMessage } from "../api/client";

export function useAsyncAction(
  options: {
    onStart?: () => void;
    onSuccess?: () => void | Promise<unknown>;
  } = {},
) {
  const latest = useRef(options);
  latest.current = options;
  const pending = useRef(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const perform = useCallback(async (action: () => Promise<unknown>) => {
    pending.current += 1;
    setBusy(true);
    setError("");
    try {
      latest.current.onStart?.();
      await action();
      await latest.current.onSuccess?.();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      pending.current -= 1;
      setBusy(pending.current > 0);
    }
  }, []);
  return { busy, error, setError, perform };
}
