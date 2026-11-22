import { t } from "../../../shared/i18n";
import { useState } from "react";
import { KeyRound, LoaderCircle, Plus, Trash2 } from "lucide-react";
import { api, errorMessage } from "../../../shared/api/client";
import { Modal } from "../../../shared/ui/Modal";
import { Select } from "../../../shared/ui/Select";
import { SuggestionInput } from "../../../shared/ui/SuggestionInput";
import {
  blankModel,
  type ProviderConnection,
  type ProviderModel,
} from "./types";

type Props = {
  connection?: ProviderConnection;
  systemVault: boolean;
  onClose: () => void;
  onSaved: (connection: ProviderConnection) => void;
};
export function ProviderEditor({
  connection,
  systemVault,
  onClose,
  onSaved,
}: Props) {
  const [name, setName] = useState(connection?.name || "OpenAI");
  const [kind, setKind] = useState<"openai" | "compatible">(
    connection?.kind || "openai",
  );
  const [endpoint, setEndpoint] = useState(
    connection?.endpoint || "https://api.openai.com/v1",
  );
  const [local, setLocal] = useState(connection?.local_endpoint || false);
  const [key, setKey] = useState("");
  const [storage, setStorage] = useState(systemVault ? "system" : "session");
  const [models, setModels] = useState<ProviderModel[]>(
    connection?.models || [],
  );
  const [modelId, setModelId] = useState("");
  const [budget, setBudget] = useState(
    connection?.monthly_budget_usd?.toString() || "",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const configured = !!connection;
  const patchModel = (index: number, patch: Partial<ProviderModel>) =>
    setModels((current) =>
      current.map((m, i) => (i === index ? { ...m, ...patch } : m)),
    );
  async function save() {
    setBusy(true);
    setError("");
    try {
      const fields = {
        name,
        kind,
        endpoint,
        local_endpoint: local,
        enabled: connection?.enabled ?? true,
        models,
        concurrency: connection?.concurrency || 2,
        monthly_budget_usd: budget ? Number(budget) : null,
      };
      const saved = await api<ProviderConnection>(
        configured ? `/providers/${connection.id}` : "/providers",
        configured ? fields : { ...fields, api_key: key, storage },
        configured ? "PUT" : "POST",
      );
      setKey("");
      onSaved(saved);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={configured ? t("Choose API models") : t("Add API connection")}
      onClose={() => !busy && onClose()}
    >
      <form
        className="provider-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <p className="field-hint">
          {configured
            ? t(
                "Add the models you want in Chat. Model IDs and capabilities depend on your provider account.",
              )
            : t(
                "Connect your own account. Local models remain available without an API key.",
              )}
        </p>
        <label>
          {t("Connection name")}
          <input
            aria-label={t("Connection name")}
            required
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        {!configured && (
          <>
            <label>
              {t("Provider")}
              <Select
                aria-label={t("API provider")}
                value={kind}
                onValueChange={(value) => {
                  setKind(value as typeof kind);
                  setName(
                    value === "openai" ? "OpenAI" : t("My API connection"),
                  );
                  setEndpoint(
                    value === "openai" ? "https://api.openai.com/v1" : "",
                  );
                  setLocal(false);
                }}
              >
                <option value="openai">{t("OpenAI")}</option>
                <option value="compatible">{t("OpenAI-compatible API")}</option>
              </Select>
            </label>
            {kind === "compatible" && (
              <>
                <label>
                  {t("API base address")}
                  <input
                    aria-label={t("API base address")}
                    type="url"
                    required
                    placeholder="https://your-provider.example/v1"
                    value={endpoint}
                    onChange={(e) => setEndpoint(e.target.value)}
                  />
                </label>
                <label className="provider-check">
                  <input
                    type="checkbox"
                    checked={local}
                    onChange={(e) => setLocal(e.target.checked)}
                  />
                  {t("Local server on this computer (127.0.0.1 or ::1)")}
                </label>
                <p className="field-hint">
                  {t(
                    "Compatible connections use the Chat Completions protocol. Only supported models and parameters will work.",
                  )}
                </p>
              </>
            )}
            <label>
              {t("API key")}
              <input
                aria-label={t("Provider API key")}
                type="password"
                autoComplete="off"
                required
                maxLength={4096}
                value={key}
                onChange={(e) => setKey(e.target.value)}
                spellCheck={false}
              />
            </label>
            <label>
              {t("Remember key")}
              <Select
                aria-label={t("Key storage")}
                value={storage}
                onValueChange={setStorage}
              >
                <option value="system" disabled={!systemVault}>
                  {t("System credential store")}
                </option>
                <option value="session">{t("This Servus session only")}</option>
              </Select>
            </label>
            <p className="provider-key-hint">
              <KeyRound size={16} />
              {storage === "system"
                ? t(
                    "Saved outside project files and exports. Servus never displays the saved key.",
                  )
                : t("Kept in memory. Re-enter it after Servus restarts.")}
            </p>
          </>
        )}
        {configured && (
          <>
            <div className="provider-model-add">
              <label>
                {t("Model ID")}
                <SuggestionInput
                  aria-label={t("API model ID")}
                  maxLength={200}
                  value={modelId}
                  onValueChange={setModelId}
                  suggestions={connection.verified_models || []}
                  triggerLabel="Show available API models"
                  emptyLabel={t("Paste the exact model ID from your provider.")}
                  placeholder={t("Choose or paste a model ID")}
                />
              </label>
              <button
                type="button"
                className="button secondary"
                disabled={
                  !modelId.trim() || models.some((m) => m.id === modelId.trim())
                }
                onClick={() => {
                  setModels([...models, blankModel(modelId.trim())]);
                  setModelId("");
                }}
              >
                <Plus size={15} />
                {t("Add model")}
              </button>
            </div>
            {!models.length && (
              <div className="provider-empty-models">
                {t(
                  "Add at least one model to make this connection available in Chat. Verify the connection first to discover model IDs.",
                )}
              </div>
            )}
            {models.map((model, index) => (
              <section className="provider-model-editor" key={model.id}>
                <header>
                  <strong>{model.id}</strong>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={t("Remove {value0} from connection", {
                      value0: model.id,
                    })}
                    onClick={() =>
                      setModels(models.filter((_, i) => i !== index))
                    }
                  >
                    <Trash2 size={15} />
                  </button>
                </header>
                <label>
                  {t("Display name")}
                  <input
                    aria-label={t("Display name for {value0}", {
                      value0: model.id,
                    })}
                    value={model.name}
                    maxLength={100}
                    placeholder={model.id}
                    onChange={(e) =>
                      patchModel(index, { name: e.target.value })
                    }
                  />
                </label>
                <details>
                  <summary>{t("Capabilities and limits")}</summary>
                  <p className="field-hint">
                    {t(
                      "Use the model's documented limits. Enable optional features only when this endpoint supports them.",
                    )}
                  </p>
                  <div className="provider-field-grid">
                    <label>
                      {t("Context tokens")}
                      <input
                        type="number"
                        min={1024}
                        max={2000000}
                        value={model.context_window}
                        onChange={(e) =>
                          patchModel(index, {
                            context_window: Number(e.target.value),
                          })
                        }
                      />
                    </label>
                    <label>
                      {t("Maximum reply tokens")}
                      <input
                        type="number"
                        min={32}
                        max={131072}
                        value={model.max_output_tokens}
                        onChange={(e) =>
                          patchModel(index, {
                            max_output_tokens: Number(e.target.value),
                          })
                        }
                      />
                    </label>
                  </div>
                  <label className="provider-check">
                    <input
                      type="checkbox"
                      checked={model.tools}
                      onChange={(e) =>
                        patchModel(index, { tools: e.target.checked })
                      }
                    />
                    {t("Supports tool calls (needed for Assistant mode)")}
                  </label>
                  <label className="provider-check">
                    <input
                      type="checkbox"
                      checked={model.temperature}
                      onChange={(e) =>
                        patchModel(index, { temperature: e.target.checked })
                      }
                    />
                    {t("Supports the creativity / temperature parameter")}
                  </label>
                  <div className="provider-field-grid">
                    <label>
                      {t("Input USD / million tokens")}
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={model.input_per_million ?? ""}
                        placeholder={t("Unknown")}
                        onChange={(e) =>
                          patchModel(index, {
                            input_per_million:
                              e.target.value === ""
                                ? null
                                : Number(e.target.value),
                          })
                        }
                      />
                    </label>
                    <label>
                      {t("Output USD / million tokens")}
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={model.output_per_million ?? ""}
                        placeholder={t("Unknown")}
                        onChange={(e) =>
                          patchModel(index, {
                            output_per_million:
                              e.target.value === ""
                                ? null
                                : Number(e.target.value),
                          })
                        }
                      />
                    </label>
                  </div>
                </details>
              </section>
            ))}
            <details>
              <summary>{t("Optional monthly budget")}</summary>
              <label>
                {t("Servus spending limit (USD)")}
                <input
                  aria-label={t("Monthly provider budget")}
                  type="number"
                  min={0.01}
                  step="any"
                  value={budget}
                  placeholder={t("No local limit")}
                  onChange={(e) => setBudget(e.target.value)}
                />
              </label>
              <p className="field-hint">
                {t(
                  "Requires token prices for each model. Servus reserves an estimate before each request; the provider's own billing controls remain authoritative.",
                )}
              </p>
            </details>
          </>
        )}
        {error && (
          <p className="error-inline" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={onClose}
          >
            {t("Cancel")}
          </button>
          <button
            className="button primary"
            disabled={busy || !name.trim() || (!configured && !key.trim())}
          >
            {busy && <LoaderCircle size={15} className="spin" />}
            {configured ? t("Save models") : t("Save connection")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
