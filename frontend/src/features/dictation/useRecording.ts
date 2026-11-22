import { useEffect, useRef, useState } from "react";
import { errorMessage } from "../../shared/api/client";
import { t } from "../../shared/i18n";
import { capturePcm, type PcmCapture } from "./pcm";
import type { Transcript } from "./state";
import { microphoneError } from "./microphones";

type Phase = "idle" | "permission" | "recording" | "transcribing";
type Session = {
  id: string;
  capture?: PcmCapture;
  stream?: MediaStream;
  chunks: Uint8Array[];
  bytes: number;
  sequence: number;
  capturedBytes: number;
  pumping: boolean;
  stopping: boolean;
  final: boolean;
  closed: boolean;
  abort: AbortController;
  completion: Promise<boolean>;
  settle: (completed: boolean) => void;
  timer?: ReturnType<typeof setInterval>;
};
const BYTES_PER_SECOND = 32000;
const MAX_CHUNK_BYTES = 6 * BYTES_PER_SECOND;
const headers = { "X-Servus-Client": "1" };

function deleteSession(id: string) {
  if (id)
    void fetch(`/api/dictation/sessions/${id}`, {
      method: "DELETE",
      headers,
      keepalive: true,
    }).catch(() => {});
}

export function useRecording(
  maxSeconds: number,
  onTranscript: (value: Transcript) => void,
  draftContext = "",
  onStart?: () => void,
  deviceId = "",
) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Transcript | null>(null);
  const mounted = useRef(false);
  const current = useRef<Session | null>(null);
  const callback = useRef(onTranscript);
  const begin = useRef(onStart);
  const context = useRef(draftContext);
  callback.current = onTranscript;
  begin.current = onStart;
  context.current = draftContext;
  const supported =
    typeof AudioContext !== "undefined" &&
    typeof AudioWorkletNode !== "undefined" &&
    !!navigator.mediaDevices?.getUserMedia;

  function dispose(session: Session, completed = false) {
    session.closed = true;
    session.abort.abort();
    clearInterval(session.timer);
    session.capture?.cancel();
    session.stream?.getTracks().forEach((track) => track.stop());
    session.chunks = [];
    session.bytes = 0;
    deleteSession(session.id);
    if (current.current === session) current.current = null;
    session.settle(completed);
  }
  function cancel() {
    if (current.current) dispose(current.current);
    if (mounted.current) setPhase("idle");
  }
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (current.current) dispose(current.current);
    };
  }, []);

  function fail(session: Session, cause: unknown) {
    if (current.current !== session || session.closed) return;
    dispose(session);
    if (!mounted.current) return;
    setError(errorMessage(cause));
    setPhase("idle");
  }

  async function pump(session: Session) {
    if (
      session.closed ||
      session.pumping ||
      (!session.final && session.bytes < BYTES_PER_SECOND)
    )
      return;
    session.pumping = true;
    try {
      do {
        const length = Math.min(session.bytes, MAX_CHUNK_BYTES);
        const data = new Uint8Array(length);
        let used = 0;
        while (used < length) {
          const chunk = session.chunks[0];
          const count = Math.min(chunk.length, length - used);
          data.set(chunk.subarray(0, count), used);
          if (count === chunk.length) session.chunks.shift();
          else session.chunks[0] = chunk.subarray(count);
          used += count;
        }
        session.bytes -= length;
        const final = session.final && session.bytes === 0;
        const response = await fetch(
          `/api/dictation/sessions/${session.id}/chunks?sequence=${session.sequence}&final=${final}`,
          {
            method: "POST",
            body: data,
            headers: { ...headers, "Content-Type": "application/octet-stream" },
            signal: AbortSignal.any([
              session.abort.signal,
              AbortSignal.timeout(310000),
            ]),
          },
        );
        const value = await response.json();
        if (!response.ok)
          throw new Error(
            typeof value.detail === "string"
              ? value.detail
              : t("Dictation could not finish. Try again."),
          );
        if (session.closed || current.current !== session || !mounted.current)
          return;
        session.sequence++;
        setResult(value);
        callback.current(value);
        if (final) {
          dispose(session, true);
          setPhase("idle");
          if (!value.text?.trim() && !value.language)
            setError(
              t(
                "No speech was detected. Check the microphone and try speaking a little longer.",
              ),
            );
          return;
        }
      } while (
        !session.closed &&
        (session.final || session.bytes >= BYTES_PER_SECOND)
      );
    } catch (cause) {
      fail(session, cause);
    } finally {
      session.pumping = false;
    }
  }

  async function stop() {
    const session = current.current;
    if (!session) return true;
    if (session.closed || session.stopping) return session.completion;
    session.stopping = true;
    clearInterval(session.timer);
    if (!session.capture) {
      dispose(session, true);
      setPhase("idle");
      return session.completion;
    }
    setPhase("transcribing");
    try {
      await session.capture.stop();
      if (!session.closed) {
        session.final = true;
        void pump(session);
      }
    } catch (cause) {
      fail(session, cause);
    }
    return session.completion;
  }

  async function start() {
    if (!supported || current.current) return;
    let settle!: Session["settle"];
    const completion = new Promise<boolean>((resolve) => {
      settle = resolve;
    });
    const session: Session = {
      id: "",
      chunks: [],
      bytes: 0,
      sequence: 0,
      capturedBytes: 0,
      pumping: false,
      stopping: false,
      final: false,
      closed: false,
      abort: new AbortController(),
      completion,
      settle,
    };
    current.current = session;
    setError("");
    setResult(null);
    setSeconds(0);
    setPhase("permission");
    try {
      const source = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        },
        video: false,
      });
      session.stream = source;
      if (session.closed || !mounted.current) {
        source.getTracks().forEach((track) => track.stop());
        return;
      }
      begin.current?.();
      const response = await fetch("/api/dictation/sessions", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ context: context.current.slice(-500) }),
        // Finish creation after cancellation so its returned id can be released.
        signal: AbortSignal.timeout(15000),
      });
      const value = await response.json();
      if (!response.ok)
        throw new Error(
          typeof value.detail === "string"
            ? value.detail
            : t("Dictation could not start. Try again."),
        );
      session.id = value.id;
      if (session.closed || !mounted.current) {
        deleteSession(session.id);
        return;
      }
      const capture = await capturePcm(source, (chunk) => {
        if (session.closed || session.final) return;
        const remaining = maxSeconds * BYTES_PER_SECOND - session.capturedBytes;
        chunk = chunk.subarray(0, Math.max(0, remaining));
        session.capturedBytes += chunk.length;
        session.chunks.push(chunk);
        session.bytes += chunk.length;
        if (session.bytes > 24 * BYTES_PER_SECOND) {
          fail(
            session,
            new Error(
              t(
                "Speech recognition cannot keep up on this computer. Your current words are kept. Try shorter phrases or close other busy apps.",
              ),
            ),
          );
          return;
        }
        if (!session.stopping) void pump(session);
        if (session.capturedBytes >= maxSeconds * BYTES_PER_SECOND) void stop();
      });
      session.capture = capture;
      if (session.closed || !mounted.current) {
        capture.cancel();
        return;
      }
      source.getTracks().forEach((track) =>
        track.addEventListener?.("ended", () => {
          if (!session.stopping) void stop();
        }),
      );
      const started = performance.now();
      session.timer = setInterval(() => {
        const elapsed = Math.floor((performance.now() - started) / 1000);
        setSeconds(elapsed);
        if (elapsed >= maxSeconds) void stop();
      }, 250);
      setPhase("recording");
    } catch (cause) {
      fail(session, new Error(microphoneError(cause)));
    }
  }
  return { phase, seconds, error, result, supported, start, stop, cancel };
}
