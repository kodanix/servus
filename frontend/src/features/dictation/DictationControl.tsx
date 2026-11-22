import { t } from "../../shared/i18n";
import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import { LoaderCircle, Mic, Square, X } from "lucide-react";
import { Modal } from "../../shared/ui/Modal";
import { CopyButton } from "../../shared/ui/CopyButton";
import { SpeechSetup } from "./SpeechSetup";
import { useRecording } from "./useRecording";
import {
  useDictationPreference,
  useDictationStatus,
  type Transcript,
} from "./state";
import "./dictation.css";

export type DictationHandle = { finish: () => Promise<boolean> };

export function DictationControl({
  ref,
  disabled,
  context,
  onTranscript,
  onStart,
  onActiveChange,
  cancelSignal = 0,
}: {
  ref?: Ref<DictationHandle>;
  disabled?: boolean;
  context: string;
  onTranscript: (value: Transcript) => void;
  onStart?: () => void;
  onActiveChange?: (value: boolean) => void;
  cancelSignal?: number;
}) {
  const { data: status } = useDictationStatus();
  const { deviceId } = useDictationPreference();
  const [setup, setSetup] = useState(false);
  const recording = useRecording(
    status?.max_seconds || 120,
    onTranscript,
    context,
    onStart,
    deviceId,
  );
  useImperativeHandle(ref, () => ({ finish: recording.stop }));
  const cancelVersion = useRef(cancelSignal);
  useEffect(() => () => onActiveChange?.(false), [onActiveChange]);
  useEffect(() => {
    onActiveChange?.(recording.phase !== "idle");
  }, [recording.phase, onActiveChange]);
  useEffect(() => {
    if (cancelVersion.current !== cancelSignal || disabled) recording.cancel();
    cancelVersion.current = cancelSignal;
  }, [cancelSignal, disabled]);
  useEffect(() => () => recording.cancel(), [deviceId]);
  const listening = recording.phase === "recording";
  const working =
    recording.phase === "permission" || recording.phase === "transcribing";
  const label = listening
    ? t("Stop dictation")
    : working
      ? t("Transcribing…")
      : t("Dictate a message");
  function toggle() {
    if (listening) void recording.stop();
    else if (!status?.ready) setSetup(true);
    else void recording.start();
  }
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        event.shiftKey &&
        event.code === "Space" &&
        !event.repeat &&
        !document.querySelector('dialog[open], [role="dialog"]')
      ) {
        if (disabled || working || !recording.supported) return;
        event.preventDefault();
        toggle();
      }
    };
    document.addEventListener("keydown", keydown);
    return () => document.removeEventListener("keydown", keydown);
  });
  return (
    <div className="dictation-control">
      <button
        type="button"
        className={`icon-button dictation-mic ${listening ? "listening" : ""}`}
        aria-label={label}
        title={`${label} · Ctrl+Shift+Space`}
        aria-pressed={listening}
        disabled={disabled || working || !recording.supported}
        onClick={toggle}
      >
        {working ? (
          <LoaderCircle size={17} className="spin" />
        ) : listening ? (
          <Square size={17} />
        ) : (
          <Mic size={17} />
        )}
      </button>
      {(listening || working) && (
        <>
          <span
            className="dictation-inline-status"
            role="status"
            aria-live={listening ? "off" : "polite"}
          >
            {listening
              ? t("Listening · {value0}s", { value0: recording.seconds })
              : recording.phase === "permission"
                ? t("Allow microphone access")
                : t("Transcribing…")}
          </span>
          <button
            type="button"
            className="icon-button"
            aria-label={t("Cancel dictation")}
            title={t("Cancel dictation")}
            onClick={recording.cancel}
          >
            <X size={14} />
          </button>
        </>
      )}
      {recording.error && (
        <div className="dictation-feedback" role="alert">
          <p>{recording.error}</p>
          {!!recording.result?.text && (
            <>
              <textarea
                readOnly
                value={recording.result.text}
                aria-label={t("Dictated text")}
              />
              <CopyButton
                value={recording.result.text}
                label={t("Copy transcript")}
              />
            </>
          )}
        </div>
      )}
      {setup && (
        <Modal
          title={t("Voice dictation setup")}
          onClose={() => setSetup(false)}
        >
          <SpeechSetup />
          <p className="field-hint">
            {t(
              "After setup, close this panel and click the microphone. Words appear in your draft as you speak. Click again to finish, then review before sending.",
            )}
          </p>
        </Modal>
      )}
    </div>
  );
}
