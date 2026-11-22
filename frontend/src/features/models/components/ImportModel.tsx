import { serverText } from "../../../shared/i18n/messages";
import { getLocale, t } from "../../../shared/i18n";

import {
  ArrowDownToLine,
  ArrowRight,
  Box,
  Check,
  ExternalLink,
  File,
  FolderOpen,
  HardDrive,
  LoaderCircle,
  Search,
} from "lucide-react";
import type { FormEvent } from "react";
import { useState } from "react";
import { api, errorMessage } from "../../../shared/api/client";
import type { HubInfo, Job, SearchModel } from "../../../shared/api/types";
import { familyLabel } from "../../../shared/api/types";
import { Modal } from "../../../shared/ui/Modal";
import { Select } from "../../../shared/ui/Select";
import { ModelLabels } from "./ModelLabels";

const bytes = (value: number) =>
  value >= 1e9
    ? `${(value / 1e9).toFixed(1)} GB`
    : `${Math.max(1, Math.round(value / 1e6))} MB`;

export function ImportModel({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported: (job: Job) => void;
}) {
  const [tab, setTab] = useState<"hub" | "local">("hub");
  const [source, setSource] = useState("");
  const [token, setToken] = useState("");
  const [info, setInfo] = useState<HubInfo | null>(null);
  const [results, setResults] = useState<SearchModel[] | null>(null);
  const [filename, setFilename] = useState("");
  const [kind, setKind] = useState("model");
  const [family, setFamily] = useState("auto");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  async function inspect(value = source) {
    setBusy("inspect");
    setError("");
    setInfo(null);
    try {
      const result = await api<HubInfo>("/hub/inspect", {
        source: value,
        token: token || null,
      });
      setInfo(result);
      setFilename(
        result.selected_file ||
          (!result.supported ? result.checkpoints[0] || "" : ""),
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy("");
    }
  }
  async function search(e: FormEvent) {
    e.preventDefault();
    if (source.includes("/")) {
      await inspect();
      return;
    }
    setBusy("search");
    setError("");
    setInfo(null);
    try {
      setResults(
        await api<SearchModel[]>(`/hub/search?q=${encodeURIComponent(source)}`),
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy("");
    }
  }
  async function install() {
    setBusy("import");
    setError("");
    try {
      const job = await api<Job>(
        tab === "hub" ? "/models/hub" : "/models/local",
        tab === "hub"
          ? {
              source,
              token: token || null,
              filename: filename || null,
              kind,
              family,
            }
          : { path: source.replace(/^"|"$/g, ""), kind, family },
      );
      onImported(job);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy("");
    }
  }
  async function browse(mode: "folder" | "file") {
    try {
      const result = await api<{ path: string | null }>("/system/pick-path", {
        mode,
      });
      if (result.path) setSource(result.path);
    } catch (err) {
      setError(errorMessage(err));
    }
  }
  const selectedSize = info
    ? filename
      ? info.file_sizes[filename] || 0
      : info.size_bytes
    : 0;
  return (
    <Modal title={t("Find your next model.")} onClose={onClose}>
      <p className="muted modal-intro">
        {t("Add it once. Create with it in any project.")}
      </p>
      <div className="tabs" aria-label={t("Model source")}>
        {(["hub", "local"] as const).map((value) => (
          <button
            key={value}
            className={tab === value ? "selected" : ""}
            onClick={() => {
              setTab(value);
              setSource("");
              setInfo(null);
              setError("");
              setResults(null);
            }}
          >
            {value === "hub" ? <Box size={16} /> : <HardDrive size={16} />}{" "}
            {value === "hub" ? t("Hugging Face") : t("Local files")}
          </button>
        ))}
      </div>
      <div className="form-stack">
        {tab === "hub" ? (
          <>
            <form onSubmit={search}>
              <label>
                {t("Model name or Hugging Face link")}
                <div className="input-action">
                  <input
                    autoFocus
                    value={source}
                    onChange={(e) => {
                      setSource(e.target.value);
                      setInfo(null);
                    }}
                    placeholder={t("Search models or paste owner/model")}
                  />
                  <button
                    className="icon-button"
                    disabled={!!busy}
                    aria-label={t("Search or inspect model")}
                  >
                    {busy === "inspect" || busy === "search" ? (
                      <LoaderCircle className="spin" size={18} />
                    ) : (
                      <Search size={18} />
                    )}
                  </button>
                </div>
              </label>
            </form>
            {!info && !results && (
              <button
                className="suggested-model"
                disabled={!!busy}
                onClick={() => {
                  setSource("segmind/SSD-1B");
                  void inspect("segmind/SSD-1B");
                }}
              >
                <span className="model-icon">
                  <Box size={21} />
                </span>
                <span>
                  <strong>{t("SSD-1B")}</strong>
                  <small>{t("A compact SDXL model · Apache 2.0")}</small>
                </span>
                <span className="tag">{t("Start here")}</span>
                <ArrowRight size={17} />
              </button>
            )}
            {results && !info && (
              <div className="search-results">
                {results.length === 0 ? (
                  <p className="muted">
                    {t("No models found. Try a repository link.")}
                  </p>
                ) : (
                  results.map((result) => (
                    <button
                      key={result.id}
                      disabled={!!busy}
                      onClick={() => {
                        setSource(result.id);
                        void inspect(result.id);
                      }}
                    >
                      <Box size={17} />
                      <span>
                        <strong>{result.id}</strong>
                        <small>
                          {result.license} ·{" "}
                          {result.downloads.toLocaleString(getLocale())}{" "}
                          {t("downloads")}
                        </small>
                      </span>
                      <ArrowRight size={16} />
                    </button>
                  ))
                )}
              </div>
            )}
            <details className="token-details">
              <summary>{t("Private or gated model?")}</summary>
              <label>
                {t("Hugging Face read token")}
                <input
                  type="password"
                  autoComplete="off"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder={t("hf_…")}
                />
              </label>
              <p className="field-hint">
                {t(
                  "Used only for this import. Never saved by Servus. Accept gated model terms on Hugging Face first.",
                )}
              </p>
            </details>
            {info && (
              <div className="model-preview">
                <div className="preview-heading">
                  <span className="model-icon">
                    <Box size={22} />
                  </span>
                  <div>
                    <strong>{info.id}</strong>
                    <a href={info.url} target="_blank" rel="noreferrer">
                      {t("Model card ")}
                      <ExternalLink size={12} />
                    </a>
                  </div>
                </div>
                <div className="model-facts">
                  <span>
                    {info.family ? familyLabel(info.family) : t("Model files")}
                  </span>
                  <span>{info.license}</span>
                  <span>{bytes(selectedSize)}</span>
                </div>
                <ModelLabels labels={info.labels} />
                {(info.checkpoints.length > 0 || info.selected_file) && (
                  <label>
                    {t("What to download")}
                    <Select
                      value={filename}
                      onValueChange={(nextValue) => setFilename(nextValue)}
                    >
                      {info.supported && (
                        <option value="">
                          {t("Complete model (automatic setup)")}
                        </option>
                      )}
                      {[
                        ...new Set([
                          ...info.checkpoints,
                          ...(info.selected_file ? [info.selected_file] : []),
                        ]),
                      ].map((file) => (
                        <option key={file} value={file}>
                          {file}
                        </option>
                      ))}
                    </Select>
                  </label>
                )}
                {!info.supported && !filename && (
                  <p className="error-inline">
                    {serverText(info.reason || "")}
                  </p>
                )}
                {info.supported && !filename && (
                  <p className="field-hint">
                    <Check size={13} />
                    {t(
                      " Compatible model. Required files will be downloaded automatically.",
                    )}
                  </p>
                )}
                <p className="field-hint">
                  {t(
                    "Model weights keep the license shown above; they are separate from Servus’s MIT license.",
                  )}
                </p>
              </div>
            )}
          </>
        ) : (
          <>
            <label>
              {t("Model file or folder")}
              <input
                autoFocus
                value={source}
                onChange={(e) => setSource(e.target.value)}
                placeholder={t("C:\\Models\\my-model.safetensors")}
              />
            </label>
            <div className="browse-buttons">
              <button
                className="button secondary"
                onClick={() => browse("file")}
              >
                <File size={16} />
                {t("Choose file")}
              </button>
              <button
                className="button secondary"
                onClick={() => browse("folder")}
              >
                <FolderOpen size={16} />
                {t("Choose folder")}
              </button>
            </div>
            <p className="field-hint">
              {t(
                "Safetensors checkpoints, LoRAs, and Diffusers folders. Existing weights stay in their current location. Single-file models may need a small setup download.",
              )}
            </p>
          </>
        )}
        {(tab === "local" || filename) && (
          <div className="two-fields">
            <label>
              {t("File type")}
              <Select
                value={kind}
                onValueChange={(nextValue) => setKind(nextValue)}
              >
                <option value="model">{t("Base model")}</option>
                <option value="lora">{t("LoRA add-on")}</option>
              </Select>
            </label>
            <label>
              {t("Model family")}
              <Select
                value={family}
                onValueChange={(nextValue) => setFamily(nextValue)}
              >
                <option value="auto">{t("Detect automatically")}</option>
                <option value="sdxl">{t("SDXL")}</option>
                <option value="sd">{t("SD 1.x")}</option>
                <option value="flux">{t("FLUX.1")}</option>
              </Select>
            </label>
          </div>
        )}
        {error && (
          <p className="error-inline" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button className="button secondary" onClick={onClose}>
            {t("Cancel")}
          </button>
          <button
            className="button primary"
            disabled={
              !!busy ||
              !source.trim() ||
              (tab === "hub" && (!info || (!info.supported && !filename)))
            }
            onClick={install}
          >
            {busy === "import" ? (
              <LoaderCircle className="spin" size={17} />
            ) : (
              <ArrowDownToLine size={17} />
            )}{" "}
            {tab === "hub"
              ? t("Download model{value0}", {
                  value0: info ? ` · ${bytes(selectedSize)}` : "",
                })
              : t("Add model")}
          </button>
        </div>
      </div>
    </Modal>
  );
}
