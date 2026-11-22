import { t } from "../../shared/i18n";
import { useEffect, useState } from "react";
import { api, errorMessage } from "../../shared/api/client";
import { Modal } from "../../shared/ui/Modal";
import { Select } from "../../shared/ui/Select";
import "../workspace/operations.css";
import { chatApi } from "./api";
import type { Chat, TextModel } from "./types";
import {
  ContextSettings,
  type ContextValues,
} from "../../shared/model/ContextSettings";

type Profile = ContextValues & {
  id?: string;
  name: string;
  model_id: string;
  system_prompt: string;
  temperature: number;
  max_tokens: number;
  context_window: number;
  assistant_enabled: boolean;
  assistant_max_steps: number;
  assistant_max_seconds: number;
  skill_ids: string[];
  mcp_tools: string[];
};
type Options = {
  skills: { id: string; name: string }[];
  tools: { id: string; name: string }[];
};
export function ProfilesDialog({
  chat,
  models,
  modelId,
  onClose,
  onApplied,
}: {
  chat: Chat | null;
  models: TextModel[];
  modelId: string;
  onClose: () => void;
  onApplied: (chat: Chat) => void;
}) {
  const initial: Profile = {
    name: "",
    model_id: modelId,
    system_prompt: chat?.system_prompt || "You are a helpful local assistant.",
    temperature: chat?.temperature ?? 0.7,
    max_tokens: chat?.max_tokens ?? 512,
    context_window: chat?.context_window ?? 4096,
    context_mode: chat?.context_mode ?? "auto",
    context_preference: chat?.context_preference ?? "balanced",
    context_target: chat?.context_target ?? 65536,
    context_limit: chat?.context_limit ?? null,
    auto_compact: chat?.auto_compact ?? true,
    memory_reserve_mb: chat?.memory_reserve_mb ?? 1024,
    assistant_enabled: !!chat?.assistant_enabled,
    assistant_max_steps: chat?.assistant_max_steps ?? 32,
    assistant_max_seconds: chat?.assistant_max_seconds ?? 1800,
    skill_ids: chat?.skill_ids || [],
    mcp_tools: chat?.mcp_tools || [],
  };
  const [profiles, setProfiles] = useState<Profile[]>([]),
    [form, setForm] = useState(initial),
    [options, setOptions] = useState<Options>({ skills: [], tools: [] });
  const [selected, setSelected] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [confirmation, setConfirmation] = useState("");
  useEffect(() => {
    void api<Profile[]>("/text/profiles")
      .then(setProfiles)
      .catch((e) => setError(errorMessage(e)));
  }, []);
  useEffect(() => {
    let alive = true;
    if (form.model_id)
      void api<Options>(`/text/profiles/options/${form.model_id}`)
        .then((o) => {
          if (alive) setOptions(o);
        })
        .catch((e) => {
          if (alive) setError(errorMessage(e));
        });
    return () => {
      alive = false;
    };
  }, [form.model_id]);
  const patch = (p: Partial<Profile>) => setForm((f) => ({ ...f, ...p }));
  async function save(apply: boolean) {
    setBusy(true);
    setError("");
    try {
      const fields = {
        name: form.name,
        model_id: form.model_id,
        system_prompt: form.system_prompt,
        temperature: form.temperature,
        max_tokens: form.max_tokens,
        context_window: form.context_window,
        context_mode: form.context_mode,
        context_preference: form.context_preference ?? "balanced",
        context_target: form.context_target ?? 65536,
        context_limit: form.context_limit,
        auto_compact: form.auto_compact,
        memory_reserve_mb: form.memory_reserve_mb,
        assistant_enabled: form.assistant_enabled,
        assistant_max_steps: form.assistant_max_steps ?? 32,
        assistant_max_seconds: form.assistant_max_seconds ?? 1800,
        skill_ids: form.skill_ids,
        mcp_tools: form.mcp_tools,
      };
      const result = await api<Profile>(
        `/text/profiles${selected ? "/" + selected : ""}`,
        fields,
        selected ? "PUT" : "POST",
      );
      setSelected(result.id!);
      setForm(result);
      setProfiles(await api<Profile[]>("/text/profiles"));
      if (apply) {
        onApplied(
          await chatApi.request(`/text/profiles/${result.id}/apply`, {
            chat_id: chat?.id || null,
          }),
        );
        onClose();
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={t("Model profiles")} onClose={onClose} wide>
      <div className="profile-editor">
        <p className="field-hint">
          {t(
            "Save a ready-to-use setup for writing, coding or another task. Profiles keep their own skill and tool selection; disabled extensions stay unavailable.",
          )}
        </p>
        <label>
          {t("Saved profile")}
          <Select
            aria-label={t("Saved profile")}
            value={selected}
            onValueChange={(nextValue) => {
              const id = nextValue;
              setSelected(id);
              setConfirmation("");
              setForm({ ...initial, ...profiles.find((p) => p.id === id) });
            }}
          >
            <option value="">{t("New profile from current settings")}</option>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </label>
        <label>
          {t("Profile name")}
          <input
            aria-label={t("Profile name")}
            value={form.name}
            maxLength={80}
            onChange={(e) => patch({ name: e.target.value })}
            placeholder={t("Writing")}
          />
        </label>
        <label>
          {t("Model")}
          <Select
            aria-label={t("Profile model")}
            value={form.model_id}
            onValueChange={(nextValue) =>
              patch({ model_id: nextValue, skill_ids: [], mcp_tools: [] })
            }
          >
            {!models.length && (
              <option value="">{t("Import a model first")}</option>
            )}
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </Select>
        </label>
        <label>
          {t("Instructions")}
          <textarea
            aria-label={t("Profile instructions")}
            rows={4}
            value={form.system_prompt}
            maxLength={4000}
            onChange={(e) => patch({ system_prompt: e.target.value })}
          />
        </label>
        <div className="profile-grid">
          <label>
            {t("Temperature")}
            <input
              type="number"
              step="0.1"
              min={0}
              max={1.5}
              value={form.temperature}
              onChange={(e) => patch({ temperature: +e.target.value })}
            />
          </label>
          <label>
            {t("Reply tokens")}
            <input
              type="number"
              min={32}
              max={2048}
              value={form.max_tokens}
              onChange={(e) => patch({ max_tokens: +e.target.value })}
            />
          </label>
        </div>
        <ContextSettings
          modelId={form.model_id}
          value={form}
          onChange={patch}
        />
        <label className="ops-check">
          <input
            type="checkbox"
            checked={form.assistant_enabled}
            onChange={(e) => patch({ assistant_enabled: e.target.checked })}
          />
          {t("Enable Assistant mode when this profile is applied")}
        </label>
        <fieldset>
          <legend>{t("Skills")}</legend>
          <div className="profile-options">
            {options.skills.map((s) => (
              <label className="ops-check" key={s.id}>
                <input
                  type="checkbox"
                  checked={form.skill_ids.includes(s.id)}
                  onChange={(e) =>
                    patch({
                      skill_ids: e.target.checked
                        ? [...form.skill_ids, s.id]
                        : form.skill_ids.filter((id) => id !== s.id),
                    })
                  }
                />
                {s.name}
              </label>
            ))}
            {!options.skills.length && (
              <p className="field-hint">
                {t(
                  "Enable and assign skills to this model in Extensions first.",
                )}
              </p>
            )}
          </div>
        </fieldset>
        <fieldset>
          <legend>{t("Allowed MCP tools")}</legend>
          <div className="profile-options">
            {options.tools.map((t) => (
              <label className="ops-check" key={t.id}>
                <input
                  type="checkbox"
                  checked={form.mcp_tools.includes(t.id)}
                  onChange={(e) =>
                    patch({
                      mcp_tools: e.target.checked
                        ? [...form.mcp_tools, t.id]
                        : form.mcp_tools.filter((id) => id !== t.id),
                    })
                  }
                />
                {t.name}
              </label>
            ))}
            {!options.tools.length && (
              <p className="field-hint">
                {t(
                  "No MCP tools enabled for this model. No selection means no external tools for this profile.",
                )}
              </p>
            )}
          </div>
        </fieldset>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="ops-actions">
          <button
            className="button primary"
            disabled={busy || !form.name.trim() || !form.model_id}
            onClick={() => void save(true)}
          >
            {t("Save & use profile")}
          </button>
          <button
            className="button secondary"
            disabled={busy || !form.name.trim() || !form.model_id}
            onClick={() => void save(false)}
          >
            {t("Save profile")}
          </button>
        </div>
        {selected && (
          <details>
            <summary>{t("Delete this profile")}</summary>
            <p className="field-hint">
              {t(
                "Chats that used it keep their settings. Type its saved name to permanently delete the profile.",
              )}
            </p>
            <input
              aria-label={t("Confirm profile deletion")}
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
            />
            <button
              className="button secondary danger"
              disabled={
                busy ||
                confirmation !== profiles.find((p) => p.id === selected)?.name
              }
              onClick={async () => {
                setBusy(true);
                try {
                  await api(`/text/profiles/${selected}/delete`, {
                    confirmation,
                  });
                  setProfiles(await api<Profile[]>("/text/profiles"));
                  setSelected("");
                  setForm(initial);
                  setConfirmation("");
                } catch (e) {
                  setError(errorMessage(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {t("Delete profile")}
            </button>
          </details>
        )}
      </div>
    </Modal>
  );
}
