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
    <Modal title={t("Add pictures")} onClose={busy ? () => {} : onClose}>
      <form
        className="training-dialog-form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <label>
          {t("Name of this set")}
          <input
            value={name}
            maxLength={80}
            required
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label>
          {t("Folder with the pictures")}
          <div className="path-input-row">
            <input
              value={path}
              required
              placeholder={t("Press Browse to choose a folder")}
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
            "Up to 200 pictures. Servus works with copies, your own stay as they are.",
          )}
        </p>
        <label>
          {t("What do these pictures show?")}
          <textarea
            value={caption}
            maxLength={1000}
            rows={3}
            placeholder={t("For example: a photo of milocat, a grey cat")}
            onChange={(event) => setCaption(event.target.value)}
          />
        </label>
        <p className="field-hint">
          {t(
            "Use one made-up word, such as “milocat”. Later you write that word to get the same cat.",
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
          {busy ? t("Copying…") : t("Add pictures")}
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
      title={t("Describe the pictures")}
      onClose={busy ? () => {} : onClose}
      wide
    >
      <div className="training-dialog-form">
        <p className="muted">
          {t(
            "Say in a few words what each picture shows. Use your made-up word every time.",
          )}
        </p>
        <div className="caption-fill">
          <input
            aria-label={t("Caption for missing images")}
            placeholder={t("One description for all empty ones")}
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
            {t("Fill {count} empty", { count: missing })}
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
            {t("{done} of {total} described", {
              done: dataset.items.length - missing,
              total: dataset.items.length,
            })}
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
            {t("Save")}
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
