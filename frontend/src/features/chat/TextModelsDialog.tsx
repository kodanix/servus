import { t } from "../../shared/i18n";
import { Box, Check, Download, FolderOpen, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { api, errorMessage } from "../../shared/api/client";
import { formatBytes as size } from "../../shared/lib/format";
import { Modal } from "../../shared/ui/Modal";
import { Select } from "../../shared/ui/Select";
import { GgufMemoryFields, SavedGgufMemory } from "./GgufMemorySettings";
import { defaultGgufConfig } from "../../shared/lib/model-memory";
import "./gguf.css";
import type { TextModel } from "./types";
import { ChatModelGallery } from "../models/ChatModelGallery";
import { useAdvancedFeatures } from "../../shared/lib/advancedFeatures";
import { friendlyModelName } from "../../shared/lib/modelNames";

type HubInfo = {
  id: string;
  family: string;
  license: string;
  size_bytes: number;
  revision: string;
  format?: string;
  filename?: string;
  variants?: {
    filename: string;
    size_bytes: number;
    compatible: boolean;
    reason?: string;
  }[];
};

export function TextModelsDialog({
  models,
  onClose,
  onUse,
  onImported,
  initialSource,
  gallery = true,
}: {
  models: TextModel[];
  onClose: () => void;
  onUse: (id: string) => void;
  onImported: () => void;
  initialSource?: string;
  gallery?: boolean;
}) {
  const advanced = useAdvancedFeatures();
  const [manual, setManual] = useState(advanced || !gallery || !!initialSource);
  const [mode, setMode] = useState("hub");
  const [source, setSource] = useState(initialSource || "Qwen/Qwen3-4B-GGUF");
  const [path, setPath] = useState("");
  const [token, setToken] = useState("");
  const [info, setInfo] = useState<HubInfo | null>(null);
  const [filename, setFilename] = useState("");
  const [runtimeConfig, setRuntimeConfig] = useState(defaultGgufConfig);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function perform(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={t("Chat models")} onClose={() => !busy && onClose()}>
      <div className="text-model-dialog">
        {!!models.length && (
          <div className="text-installed-models">
            {models.map((m) => (
              <div key={m.id}>
                <Box size={19} />
                <div>
                  <strong title={m.name}>
                    {advanced ? m.name : friendlyModelName(m.name)}
                  </strong>
                  <p>
                    {advanced
                      ? `${m.family} · ${size(m.size_bytes)} · ${m.license}`
                      : t("{value0} · runs offline", {
                          value0: size(m.size_bytes),
                        })}
                  </p>
                  {advanced && m.backend === "llama.cpp" && (
                    <SavedGgufMemory model={m} onSaved={onImported} />
                  )}
                </div>
                <button
                  className="button secondary"
                  onClick={() => onUse(m.id)}
                >
                  <Check size={14} />
                  {t("Use")}
                </button>
              </div>
            ))}
          </div>
        )}
        {gallery && (
          <>
            <h3 className="text-model-heading">
              {t("Free models you can add")}
            </h3>
            <ChatModelGallery compact hideInstalled onChanged={onImported} />
          </>
        )}
        {!manual ? (
          <button className="text-button" onClick={() => setManual(true)}>
            {t("Add a different model from Hugging Face or a file")}
          </button>
        ) : (
          <>
            {gallery && (
              <h3 className="text-model-heading">
                {t("Add a different model")}
              </h3>
            )}
            <div className="text-import-tabs">
              <button
                className={mode === "hub" ? "active" : ""}
                onClick={() => setMode("hub")}
              >
                {t("Hugging Face")}
              </button>
              <button
                className={mode === "local" ? "active" : ""}
                onClick={() => setMode("local")}
              >
                {t("Local file or folder")}
              </button>
            </div>
            <p className="field-hint">
              {t(
                "Paste the name or link of a chat model from Hugging Face, or choose a model file you already have. Models in GGUF format work best. Servus saves it once, then it runs on your computer.",
              )}
            </p>
            {mode === "hub" ? (
              <>
                <label>
                  {t("Model repository")}
                  <input
                    aria-label={t("Text model repository")}
                    value={source}
                    onChange={(e) => {
                      setSource(e.target.value);
                      setInfo(null);
                      setFilename("");
                    }}
                    placeholder={t("owner/model-name or Hugging Face link")}
                  />
                </label>
                <details>
                  <summary>{t("Private or gated model")}</summary>
                  <label>
                    {t("Hugging Face read token")}
                    <input
                      type="password"
                      autoComplete="off"
                      value={token}
                      onChange={(e) => {
                        setToken(e.target.value);
                        setInfo(null);
                      }}
                    />
                    <span className="field-hint">
                      {t(
                        "Used only for this import. Not saved to the chat or catalogue.",
                      )}
                    </span>
                  </label>
                </details>
                {info && (
                  <div className="text-model-preview">
                    <Box size={21} />
                    <div>
                      <strong>{info.id}</strong>
                      <p>
                        {info.family} ·{" "}
                        {size(
                          info.variants?.find((v) => v.filename === filename)
                            ?.size_bytes ?? info.size_bytes,
                        )}{" "}
                        {t("download")}
                      </p>
                      <span>
                        {t("Publisher license: ")}
                        {info.license}
                      </span>
                    </div>
                  </div>
                )}
                {info?.variants && (
                  <>
                    <label>
                      {t("Quantization file")}
                      <Select
                        aria-label={t("GGUF quantization")}
                        value={filename}
                        onValueChange={setFilename}
                      >
                        <option value="">{t("Choose one quantization")}</option>
                        {info.variants.map((v) => (
                          <option
                            key={v.filename}
                            value={v.filename}
                            disabled={!v.compatible}
                          >
                            {v.filename} · {size(v.size_bytes)}
                            {v.reason
                              ? t(" · {value0}", { value0: v.reason })
                              : ""}
                          </option>
                        ))}
                      </Select>
                    </label>
                    <p className="field-hint">
                      {t(
                        "Only this variant and its required shards are downloaded. Weight size is not total RAM/VRAM usage. Unsupported patches and specialized runtimes are disabled.",
                      )}
                    </p>
                    <details>
                      <summary>{t("Memory settings")}</summary>
                      <GgufMemoryFields
                        value={runtimeConfig}
                        onChange={setRuntimeConfig}
                      />
                    </details>
                  </>
                )}
                <button
                  className="button primary"
                  disabled={
                    busy ||
                    !source.trim() ||
                    Boolean(info?.variants && !filename)
                  }
                  onClick={() =>
                    void perform(async () => {
                      if (!info) {
                        const preview = await api<HubInfo>(
                          "/text/models/inspect",
                          {
                            source,
                            token: token || null,
                          },
                        );
                        setInfo(preview);
                        setFilename(preview.filename || "");
                      } else {
                        await api("/text/models/hub", {
                          source: `https://huggingface.co/${info.id}/tree/${info.revision}`,
                          token: token || null,
                          filename: filename || null,
                          runtime_config: runtimeConfig,
                        });
                        onImported();
                        onClose();
                      }
                    })
                  }
                >
                  {busy ? (
                    <LoaderCircle size={16} className="spin" />
                  ) : (
                    <Download size={16} />
                  )}
                  {info ? t("Import text model") : t("Inspect model")}
                </button>
              </>
            ) : (
              <>
                <label>
                  {t("GGUF file or complete Transformers folder")}
                  <div className="text-path-input">
                    <input
                      aria-label={t("Text model folder")}
                      value={path}
                      onChange={(e) => setPath(e.target.value)}
                      placeholder={t(
                        "C:\\Models\\chat-model.gguf or a Transformers folder",
                      )}
                    />
                    <button
                      className="icon-button"
                      title={t("Choose model folder")}
                      aria-label={t("Choose text model folder")}
                      disabled={busy}
                      onClick={() =>
                        void perform(async () => {
                          const result = await api<{ path: string | null }>(
                            "/system/pick-path",
                            { mode: "folder" },
                          );
                          if (result.path) setPath(result.path);
                        })
                      }
                    >
                      <FolderOpen size={18} />
                    </button>
                  </div>
                </label>
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() =>
                    void perform(async () => {
                      const result = await api<{ path: string | null }>(
                        "/system/pick-path",
                        { mode: "file" },
                      );
                      if (result.path) setPath(result.path);
                    })
                  }
                >
                  {t("Choose GGUF file")}
                </button>
                <p className="field-hint">
                  {t(
                    "Servus uses the files in place. Keep this folder available.",
                  )}
                </p>
                <details>
                  <summary>{t("GGUF memory settings")}</summary>
                  <GgufMemoryFields
                    value={runtimeConfig}
                    onChange={setRuntimeConfig}
                  />
                </details>
                <button
                  className="button primary"
                  disabled={busy || !path.trim()}
                  onClick={() =>
                    void perform(async () => {
                      await api("/text/models/local", {
                        path,
                        runtime_config: runtimeConfig,
                      });
                      onImported();
                      onClose();
                    })
                  }
                >
                  {busy ? (
                    <LoaderCircle size={16} className="spin" />
                  ) : (
                    <FolderOpen size={16} />
                  )}
                  {t("Add local model")}
                </button>
              </>
            )}
          </>
        )}
        {error && (
          <p className="error-inline" role="alert">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
