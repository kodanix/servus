import { serverText } from "../../shared/i18n/messages";
import { t } from "../../shared/i18n";
import { useState } from "react";
import { Download, LoaderCircle } from "lucide-react";
import { api, errorMessage } from "../../shared/api/client";
import { formatBytes } from "../../shared/lib/format";
import {
  dictationResource,
  useDictationStatus,
  type DictationStatus,
} from "./state";

export function SpeechSetup() {
  const { data, error: loadError } = useDictationStatus();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const job = data?.setup_job;
  const downloading = job && ["queued", "running"].includes(job.status);
  async function setup(verify = false) {
    setBusy(true);
    setError("");
    try {
      dictationResource.replace(
        await api<DictationStatus>(
          `/dictation/setup${verify ? "?verify=true" : ""}`,
          {},
        ),
      );
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="speech-setup">
      <p>
        <strong>{data?.model_name || t("Local voice dictation")}</strong>
        <span>
          {data?.ready
            ? t("Ready · automatic language detection")
            : t("One-time setup · audio stays on this computer")}
        </span>
      </p>
      {!data && !loadError && (
        <LoaderCircle
          className="spin"
          size={18}
          aria-label={t("Checking speech setup")}
        />
      )}
      {data && !data.runtime_available && (
        <p className="error-inline">
          {t(
            "Speech libraries are missing. Run Setup-Servus or update the desktop app.",
          )}
        </p>
      )}
      {data && !data.ready && data.runtime_available && !downloading && (
        <button
          type="button"
          className="button secondary"
          disabled={busy}
          onClick={() => void setup()}
        >
          {busy ? (
            <LoaderCircle className="spin" size={15} />
          ) : (
            <Download size={15} />
          )}
          {t("Set up dictation · ")}
          {formatBytes(data.download_bytes)}
        </button>
      )}
      {data?.ready && !downloading && (
        <details className="speech-details">
          <summary>{t("Speech model details")}</summary>
          <p className="field-hint">
            {data.license}
            {t(
              " license · CPU transcription · model files stay in the application data folder.",
            )}
          </p>
          <code>{data.path}</code>
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={() => void setup(true)}
          >
            {t("Verify speech model files")}
          </button>
        </details>
      )}
      {downloading && (
        <div role="status">
          <p>{serverText(job.message)}</p>
          <progress
            aria-label={t("Speech model download")}
            max={100}
            value={job.progress}
          />
          <button
            type="button"
            className="text-button"
            onClick={() =>
              void api(`/jobs/${job.id}/cancel`, {}).catch((cause) =>
                setError(errorMessage(cause)),
              )
            }
          >
            {t("Cancel download")}
          </button>
        </div>
      )}
      {!downloading && job?.status === "failed" && !data?.ready && (
        <p className="error-inline">{serverText(job.message)}</p>
      )}
      {(error || loadError) && (
        <p role="alert" className="error-inline">
          {error || loadError}
          <button
            type="button"
            className="text-button"
            onClick={() => void dictationResource.refresh().catch(() => {})}
          >
            {t("Check again")}
          </button>
        </p>
      )}
    </div>
  );
}
