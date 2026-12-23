import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorMessage } from "../../shared/api/client";
import { jobsResource, useJobs } from "../../shared/api/resources";
import { t } from "../../shared/i18n";
import { downloadOf, ModelCard } from "./components/ModelCard";
import "./gallery.css";

type PictureModel = {
  repo: string;
  filename: string;
  size_bytes: number;
  family: string;
  title: string;
  source: string;
  good_for: "everything" | "photos" | "scenes" | "art";
  installed_id: string | null;
};

/** One-click downloads of tested picture models that suit this computer. */
export function PictureModelGallery({
  hideInstalled = false,
  onInstalled,
  refresh = 0,
}: {
  hideInstalled?: boolean;
  onInstalled?: () => void;
  /** Change this number to read the list again. */
  refresh?: number;
}) {
  const [items, setItems] = useState<PictureModel[]>([]);
  const [starting, setStarting] = useState("");
  const [error, setError] = useState("");
  const { data: jobs } = useJobs();
  const active = jobs.filter(
    (job) =>
      job.kind === "download" &&
      ["queued", "running", "reconciling"].includes(job.status),
  ).length;
  const previous = useRef(0);
  const installed = useRef(onInstalled);
  installed.current = onInstalled;
  const load = useCallback(async () => {
    try {
      setItems(await api<PictureModel[]>("/assistant/picture-models"));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);
  useEffect(() => {
    const finished = active < previous.current;
    previous.current = active;
    void load().then(() => finished && installed.current?.());
  }, [active, load, refresh]);
  async function download(item: PictureModel) {
    setStarting(item.filename);
    setError("");
    try {
      await api("/models/hub", {
        source: item.source,
        filename: item.filename,
        kind: "model",
        family: item.family,
      });
      await jobsResource.refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setStarting("");
    }
  }
  const shown = items.filter((item) => !hideInstalled || !item.installed_id);
  return (
    <>
      {!!items.length && !shown.length && (
        <p className="muted">
          {t("You already have every recommended model.")}
        </p>
      )}
      <ul
        className="chat-model-gallery"
        aria-label={t("Picture models you can download")}
      >
        {shown.map((item, index) => (
          <ModelCard
            key={item.repo}
            title={item.title}
            summary={
              item.good_for === "photos"
                ? t("Photos that look real: people, places and things.")
                : item.good_for === "scenes"
                  ? t("Strong light and rich detail, like a scene in a film.")
                  : item.good_for === "art"
                    ? t("Paintings, fantasy and illustrations.")
                    : t("For photos, drawings and everything in between.")
            }
            size={item.size_bytes}
            recommended={!index}
            installed={!!item.installed_id}
            starting={starting === item.filename}
            job={downloadOf(jobs, item.filename)}
            onDownload={() => void download(item)}
          />
        ))}
      </ul>
      {error && (
        <p className="error-inline" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
