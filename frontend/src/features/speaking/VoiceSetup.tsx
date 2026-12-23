import { useState } from "react";
import { errorMessage } from "../../shared/api/client";
import { t } from "../../shared/i18n";
import { serverText } from "../../shared/i18n/messages";
import { DownloadButton } from "../models/components/ModelCard";
import { speakingApi, useSpeakingStatus } from "./state";

const running = (status?: string) =>
  !!status && ["queued", "running"].includes(status);

/** Gets the voices, with the progress of the download. */
export function VoiceSetup() {
  const { data, error: loadError } = useSpeakingStatus();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const job = data?.setup_job;
  async function setup() {
    setStarting(true);
    setError("");
    try {
      await speakingApi.setup();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setStarting(false);
    }
  }
  const problem =
    error ||
    loadError ||
    (job?.status === "failed" && !data?.ready ? serverText(job.message) : "") ||
    (data && !data.runtime_available
      ? t(
          "Speech libraries are missing. Run Setup-Servus or update the desktop app.",
        )
      : "");
  return (
    <>
      {data && !data.ready && data.runtime_available && (
        <DownloadButton
          title={t("Voices")}
          size={data.download_bytes}
          primary
          starting={starting}
          job={job && running(job.status) ? job : undefined}
          onDownload={() => void setup()}
        />
      )}
      {problem && (
        <p className="error-inline" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}
