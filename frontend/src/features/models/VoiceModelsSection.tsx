import {
  Download,
  FileAudio,
  LoaderCircle,
  Square,
  Volume2,
} from "lucide-react";
import { useState } from "react";
import { api, errorMessage } from "../../shared/api/client";
import { useJobs } from "../../shared/api/resources";
import type { Job } from "../../shared/api/types";
import { getLocale, t } from "../../shared/i18n";
import { serverText } from "../../shared/i18n/messages";
import { ConfirmDialog } from "../../shared/ui/ConfirmDialog";
import {
  dictationResource,
  useDictationStatus,
  type DictationStatus,
  type SpeechModel,
} from "../dictation/state";
import { FileCard } from "../files/FileCard";
import type { FileRecord } from "../files/api";
import { readAloud, stopReading, useReading } from "../speaking/reader";
import {
  speakingApi,
  useSpeakingStatus,
  type SpeakingStatus,
} from "../speaking/state";
import { VoiceSetup } from "../speaking/VoiceSetup";
import { ModelCard } from "./components/ModelCard";
import "./voice.css";

const active = (job?: { status: string } | null) =>
  !!job && ["queued", "running"].includes(job.status);

/** The Models page tab for sound: texts read aloud, and speech turned into text. */
export function VoiceModelsSection() {
  const { data } = useSpeakingStatus();
  const [removing, setRemoving] = useState(false);
  return (
    <>
      <section className="chat-models-section" aria-label={t("Text to speech")}>
        <div className="section-heading">
          <h2>{t("Text to speech")}</h2>
          {data?.ready && (
            <button className="text-button" onClick={() => setRemoving(true)}>
              {t("Remove the voices")}
            </button>
          )}
        </div>
        <p className="voice-intro">
          {t(
            "Servus reads any text in one of ten voices and saves it as a sound file. It speaks 31 languages, but not Chinese, Bengali or Urdu.",
          )}
        </p>
        {data?.ready ? (
          <VoiceStudio status={data} />
        ) : (
          <div className="voice-setup">
            <VoiceSetup />
          </div>
        )}
      </section>
      <SpeechToText />
      {removing && (
        <ConfirmDialog
          title={t("Remove the voices?")}
          action={t("Remove")}
          onClose={() => setRemoving(false)}
          onConfirm={async () => {
            stopReading();
            await speakingApi.remove();
          }}
        >
          {t("Sound files you made are kept. You can get the voices again.")}
        </ConfirmDialog>
      )}
    </>
  );
}

const voiceName = (voice: string) =>
  voice.startsWith("F")
    ? t("Woman {number}", { number: voice.slice(1) })
    : t("Man {number}", { number: voice.slice(1) });

function VoiceStudio({ status }: { status: SpeakingStatus }) {
  const reading = useReading();
  const { data: jobs } = useJobs();
  const [text, setText] = useState("");
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");
  const { voice, speed } = status.preferences;
  const job = jobs.find((item) => item.id === saving) as
    | (Job & { result?: { file?: FileRecord } | null })
    | undefined;
  const mine = reading?.id === "studio" ? reading : null;
  const playing = mine && mine.state !== "failed";
  const sample = t("Hello! I am Servus. This is how I sound.");
  async function run(action: () => Promise<unknown>) {
    setError("");
    try {
      await action();
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }
  const choose = (next: Partial<SpeakingStatus["preferences"]>) =>
    run(async () => {
      stopReading();
      await speakingApi.configure({ voice, speed, ...next });
    });
  return (
    <div className="voice-studio">
      <div className="voice-choices" role="radiogroup" aria-label={t("Voice")}>
        {status.voices.map((item) => (
          <button
            key={item}
            role="radio"
            aria-checked={item === voice}
            onClick={() =>
              void choose({ voice: item }).then(() =>
                readAloud("studio", text.trim().slice(0, 200) || sample),
              )
            }
          >
            <Volume2 size={15} aria-hidden="true" />
            {voiceName(item)}
          </button>
        ))}
      </div>
      <label className="voice-speed">
        {t("Speed")}
        <input
          type="range"
          min={0.7}
          max={1.6}
          step={0.05}
          defaultValue={speed}
          onPointerUp={(event) =>
            void choose({ speed: Number(event.currentTarget.value) })
          }
          onKeyUp={(event) =>
            void choose({ speed: Number(event.currentTarget.value) })
          }
        />
      </label>
      <textarea
        aria-label={t("Text to read aloud")}
        placeholder={t("Write or paste a text here…")}
        rows={5}
        maxLength={40000}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <div className="voice-actions">
        <button
          className="button primary"
          onClick={() =>
            playing
              ? stopReading()
              : void readAloud("studio", text.trim() || sample)
          }
        >
          {mine?.state === "preparing" ? (
            <LoaderCircle size={16} className="spin" />
          ) : playing ? (
            <Square size={14} fill="currentColor" />
          ) : (
            <Volume2 size={17} />
          )}
          {playing ? t("Stop") : t("Listen")}
        </button>
        <button
          className="button secondary"
          disabled={!text.trim() || active(job)}
          onClick={() =>
            void run(async () => {
              const started = await api<Job>("/speaking/files", {
                text,
                name: text.trim().split(/\s+/).slice(0, 6).join(" "),
                language: getLocale().split("-")[0],
              });
              setSaving(started.id);
            })
          }
        >
          {active(job) ? (
            <LoaderCircle size={16} className="spin" />
          ) : (
            <Download size={16} />
          )}
          {active(job)
            ? t("Making the file… {value0}%", {
                value0: Math.round(job!.progress),
              })
            : t("Save as MP3")}
        </button>
      </div>
      {(error || mine?.error || job?.status === "failed") && (
        <p className="error-inline" role="alert">
          {error || mine?.error || serverText(job!.message)}
        </p>
      )}
      {job?.status === "completed" && job.result?.file && (
        <FileCard file={job.result.file} />
      )}
    </div>
  );
}

const speechSummary = (id: SpeechModel["id"]) =>
  id === "base"
    ? t("Quick on every computer. Best for clear speech in big languages.")
    : id === "small"
      ? t("A good mix of speed and accuracy.")
      : t("Understands accents and smaller languages best, but takes longer.");

function SpeechToText() {
  const { data } = useDictationStatus();
  const [starting, setStarting] = useState("");
  const [error, setError] = useState("");
  const job = data?.setup_job;
  async function run(id: string, action: () => Promise<DictationStatus>) {
    setStarting(id);
    setError("");
    try {
      dictationResource.replace(await action());
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setStarting("");
    }
  }
  return (
    <section className="chat-models-section" aria-label={t("Speech to text")}>
      <div className="section-heading">
        <h2>{t("Speech to text")}</h2>
      </div>
      <p className="voice-intro">
        {t(
          "Talk instead of typing, or attach a recording to a chat and get its words. It understands about 100 languages.",
        )}
      </p>
      <ul
        className="chat-model-gallery"
        aria-label={t("Speech models you can download")}
      >
        {data?.models?.map((model) => {
          const running = job && active(job) && job.payload?.model === model.id;
          return (
            <ModelCard
              key={model.id}
              title={model.title}
              summary={speechSummary(model.id)}
              size={model.size_bytes}
              recommended={model.id === "small"}
              badge={t("Best for most people")}
              installed={model.ready}
              starting={starting === model.id}
              job={running ? (job as unknown as Job) : undefined}
              onDownload={() =>
                void run(model.id, () =>
                  api(`/dictation/setup?model=${model.id}`, {}),
                )
              }
              action={
                <span className="voice-model-actions">
                  {model.chosen ? (
                    <strong>{t("In use")}</strong>
                  ) : (
                    <button
                      className="button secondary small"
                      onClick={() =>
                        void run(model.id, () =>
                          api(`/dictation/setup?model=${model.id}`, {}),
                        )
                      }
                    >
                      {t("Use this one")}
                    </button>
                  )}
                  <button
                    className="text-button"
                    aria-label={t("Remove {value0}", { value0: model.title })}
                    onClick={() =>
                      void run(model.id, () =>
                        api(
                          `/dictation/models/${model.id}`,
                          undefined,
                          "DELETE",
                        ),
                      )
                    }
                  >
                    {t("Remove")}
                  </button>
                </span>
              }
            />
          );
        })}
      </ul>
      {(error || (job?.status === "failed" && !data?.ready)) && (
        <p className="error-inline" role="alert">
          {error || serverText(job!.message)}
        </p>
      )}
      <p className="voice-hint">
        <FileAudio size={16} aria-hidden="true" />
        {t("Recordings stay on this computer.")}
      </p>
    </section>
  );
}
