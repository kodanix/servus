import { t } from "../../shared/i18n";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  FolderOpen,
  Images,
  LoaderCircle,
} from "lucide-react";
import { useState } from "react";
import { api, errorMessage } from "../../shared/api/client";
import { Modal } from "../../shared/ui/Modal";
import type { Dataset } from "./types";
import { datasetImageUrl } from "./types";

export function ImportDataset({
  projectId,
  onClose,
  onSaved,
}: {
  projectId: string;
  onClose: () => void;
  onSaved: (dataset: Dataset) => void;
}) {
  const [name, setName] = useState(t("Training images"));
  const [path, setPath] = useState("");
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function browse() {
    try {
      const result = await api<{ path: string | null }>("/system/pick-path", {
        mode: "folder",
      });
      if (result.path) setPath(result.path);
    } catch (error) {
      setError(errorMessage(error));
    }
  }
  async function submit() {
    setBusy(true);
    setError("");
    try {
      onSaved(
        await api<Dataset>("/training/datasets", {
          project_id: projectId,
          path,
          name,
          default_caption: caption,
        }),
      );
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={t("Add training images")} onClose={busy ? () => {} : onClose}>
      <form
        className="training-dialog-form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="training-dialog-intro">
          <Images size={25} />
          <p>
            {t(
              "Choose a focused collection of images. Start with 10–30 clear, varied examples of the subject or style you want to teach.",
            )}
          </p>
        </div>
        <label>
          {t("Dataset name")}
          <input
            value={name}
            maxLength={80}
            required
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label>
          {t("Image folder")}
          <div className="path-input-row">
            <input
              value={path}
              required
              placeholder={t("Paste a folder path or browse")}
              onChange={(event) => setPath(event.target.value)}
            />
            <button
              className="button secondary"
              type="button"
              onClick={() => void browse()}
            >
              <FolderOpen size={16} />
              {t("Browse")}
            </button>
          </div>
        </label>
        <p className="field-hint">
          {t(
            "PNG, JPG, WebP or BMP · up to 200 images. Images in subfolders are not included. Copies are saved inside your project.",
          )}
        </p>
        <label>
          {t("Caption for images without a .txt file")}
          <textarea
            value={caption}
            maxLength={1000}
            rows={3}
            placeholder={t("e.g. an illustration in srvamber style")}
            onChange={(event) => setCaption(event.target.value)}
          />
        </label>
        <p className="field-hint">
          {t(
            "Matching .txt captions are imported automatically. A distinctive word such as “srvamber” can help you ask for the learned style later. You can edit every caption next.",
          )}
        </p>
        {error && (
          <p className="error-inline" role="alert">
            {error}
          </p>
        )}
        <button
          className="button primary"
          disabled={busy || !name.trim() || !path.trim()}
        >
          {busy ? (
            <LoaderCircle className="spin" size={16} />
          ) : (
            <Images size={16} />
          )}
          {busy ? t("Copying and checking images…") : t("Import images")}
        </button>
      </form>
    </Modal>
  );
}

export function EditCaptions({
  dataset,
  onClose,
  onSaved,
}: {
  dataset: Dataset;
  onClose: () => void;
  onSaved: (dataset: Dataset) => void;
}) {
  const [captions, setCaptions] = useState<Record<string, string>>(() =>
    Object.fromEntries(dataset.items.map((item) => [item.id, item.caption])),
  );
  const [fill, setFill] = useState("");
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const missing = Object.values(captions).filter(
    (caption) => !caption.trim(),
  ).length;
  async function save() {
    setBusy(true);
    setError("");
    try {
      onSaved(
        await api<Dataset>(
          `/training/datasets/${dataset.id}/captions`,
          { captions },
          "PUT",
        ),
      );
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={t("Review image captions")}
      onClose={busy ? () => {} : onClose}
      wide
    >
      <div className="training-dialog-form">
        <p className="muted">
          {t(
            "Describe what each image shows, including the subject or style word you want to learn. Captions are written by you; Servus does not invent them.",
          )}
        </p>
        <div className="caption-fill">
          <input
            aria-label={t("Caption for missing images")}
            placeholder={t("A shared caption for blank images…")}
            value={fill}
            maxLength={1000}
            onChange={(event) => setFill(event.target.value)}
          />
          <button
            className="button secondary"
            disabled={!fill.trim() || !missing}
            onClick={() =>
              setCaptions((values) =>
                Object.fromEntries(
                  Object.entries(values).map(([id, value]) => [
                    id,
                    value.trim() ? value : fill.trim(),
                  ]),
                ),
              )
            }
          >
            {t("Fill missing (")}
            {missing})
          </button>
        </div>
        <div className="caption-grid">
          {dataset.items.slice(page * 12, (page + 1) * 12).map((item) => (
            <label className="caption-item" key={item.id}>
              <img
                src={datasetImageUrl(dataset.id, item.id)}
                alt={item.original_name}
              />
              <span title={item.original_name}>{item.original_name}</span>
              <textarea
                aria-label={t("Caption for {value0}", {
                  value0: item.original_name,
                })}
                value={captions[item.id]}
                maxLength={1000}
                rows={3}
                onChange={(event) =>
                  setCaptions((values) => ({
                    ...values,
                    [item.id]: event.target.value,
                  }))
                }
                placeholder={t("Describe this image…")}
              />
            </label>
          ))}
        </div>
        <div className="caption-footer">
          <span className="muted">
            {dataset.items.length - missing} / {dataset.items.length}
            {t(" captioned")}
          </span>
          <div className="heading-actions">
            <button
              className="icon-button"
              aria-label={t("Previous caption page")}
              disabled={!page}
              onClick={() => setPage((value) => value - 1)}
            >
              <ArrowLeft size={17} />
            </button>
            <span>
              {page + 1} / {Math.ceil(dataset.items.length / 12)}
            </span>
            <button
              className="icon-button"
              aria-label={t("Next caption page")}
              disabled={(page + 1) * 12 >= dataset.items.length}
              onClick={() => setPage((value) => value + 1)}
            >
              <ArrowRight size={17} />
            </button>
          </div>
          <button
            className="button primary"
            disabled={busy}
            onClick={() => void save()}
          >
            {busy ? (
              <LoaderCircle size={16} className="spin" />
            ) : (
              <Check size={16} />
            )}
            {t("Save captions")}
          </button>
        </div>
        {error && (
          <p className="error-inline" role="alert">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
