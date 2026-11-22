import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "../../shared/api/client";
import { t } from "../../shared/i18n";

export function microphoneError(cause: unknown) {
  const name = cause instanceof DOMException ? cause.name : "";
  if (name === "NotAllowedError")
    return t(
      "Microphone access was denied. Allow it in your browser or system microphone settings, then try again.",
    );
  if (name === "NotFoundError")
    return t("No microphone was found. Connect one and try again.");
  if (name === "OverconstrainedError")
    return t("Selected microphone is unavailable. Choose another in Settings.");
  return errorMessage(cause);
}

export function useMicrophones(enabled: boolean) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [error, setError] = useState("");
  const [requesting, setRequesting] = useState(false);
  const mounted = useRef(false);
  const pending = useRef<Promise<void> | null>(null);
  const accessRequested = useRef(false);

  const refresh = useCallback((requestAccess = false): Promise<void> => {
    const media = navigator.mediaDevices;
    if (!media?.enumerateDevices || !media.getUserMedia)
      return Promise.resolve();
    accessRequested.current ||= requestAccess;
    if (pending.current) return pending.current;
    pending.current = (async () => {
      let stream: MediaStream | undefined;
      try {
        let inputs = (await media.enumerateDevices()).filter(
          (item) => item.kind === "audioinput",
        );
        if (accessRequested.current && !inputs.some((item) => item.label)) {
          if (mounted.current) setRequesting(true);
          stream = await media.getUserMedia({ audio: true, video: false });
          inputs = (await media.enumerateDevices()).filter(
            (item) => item.kind === "audioinput",
          );
        }
        if (mounted.current) {
          setDevices(
            inputs.filter(
              (item) =>
                item.deviceId &&
                item.deviceId !== "default" &&
                item.deviceId !== "communications",
            ),
          );
          setError("");
        }
      } catch (cause) {
        if (mounted.current) setError(microphoneError(cause));
      } finally {
        stream?.getTracks().forEach((track) => track.stop());
        accessRequested.current = false;
        pending.current = null;
        if (mounted.current) setRequesting(false);
      }
    })();
    return pending.current;
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const changed = () => void refresh();
    navigator.mediaDevices?.addEventListener?.("devicechange", changed);
    return () =>
      navigator.mediaDevices?.removeEventListener?.("devicechange", changed);
  }, [enabled, refresh]);
  return { devices, error, requesting, refresh };
}
