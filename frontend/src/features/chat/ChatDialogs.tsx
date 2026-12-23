import { getLocale, t } from "../../shared/i18n";

import { ContextSettings } from "../../shared/model/ContextSettings";
import { Link2, LoaderCircle, LockKeyhole, Save } from "lucide-react";
import { useEffect, useState } from "react";
import { chatApi, normalizeChatSummary } from "./api";
import { api, errorMessage } from "../../shared/api/client";
import type { ChatSummaryResponse } from "../../shared/api/generated";

import { Modal } from "../../shared/ui/Modal";
import { Select } from "../../shared/ui/Select";
import type { Chat, ChatSummary, TextModel } from "./types";

export function ContextDialog({
  chat,
  onSave,
  onClose,
}: {
  chat: Chat;
  onSave: (patch: Partial<Chat>) => Promise<void>;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState(chat.context_chat_ids);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<ChatSummary[]>([]);
  const [known, setKnown] = useState<Record<string, ChatSummary>>({});
  const [cursor, setCursor] = useState<string | null>(null);
  const [listing, setListing] = useState(false);
  useEffect(() => {
    let alive = true;
    void Promise.all(
      chat.context_chat_ids.map((id) =>
        api<ChatSummaryResponse>(`/text/chats/${id}/summary`).then(
          normalizeChatSummary,
        ),
      ),
    )
      .then((values) => {
        if (alive)
          setKnown((current) => ({
            ...current,
            ...Object.fromEntries(values.map((value) => [value.id, value])),
          }));
      })
      .catch((cause) => {
        if (alive) setError(errorMessage(cause));
      });
    return () => {
      alive = false;
    };
  }, [chat.id]);
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      void chatApi
        .page(query)
        .then((page) => {
          if (alive) {
            setItems(page.items);
            setCursor(page.next_cursor);
          }
        })
        .catch((cause) => {
          if (alive) setError(errorMessage(cause));
        });
    }, 180);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [query]);
  const candidates = [
    ...Object.values(known).filter(
      (item) =>
        selected.includes(item.id) &&
        !items.some((other) => other.id === item.id),
    ),
    ...items,
  ].filter((c) => c.id !== chat.id && (!c.archived || selected.includes(c.id)));
  return (
    <Modal title={t("Chat context")} onClose={() => !busy && onClose()}>
      <div className="chat-context-dialog">
        <div className="context-explainer">
          <LockKeyhole size={22} />
          <div>
            <strong>{t("Private to this conversation by default")}</strong>
            <p>
              {t(
                "Share up to four chats with this one. Only their completed messages are included. Sharing is one-way; their own linked chats are not added.",
              )}
            </p>
          </div>
        </div>
        <p className="field-hint">
          {t(
            "Changes apply to your next message. Earlier replies keep the context they already used. Long conversations may be shortened to fit the model.",
          )}
        </p>
        <div className="context-chat-list">
          <input
            type="search"
            aria-label={t("Search conversations")}
            placeholder={t("Search conversations")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {candidates.length ? (
            candidates.map((c) => (
              <label
                key={c.id}
                className={selected.includes(c.id) ? "selected" : ""}
              >
                <input
                  type="checkbox"
                  checked={selected.includes(c.id)}
                  disabled={
                    !selected.includes(c.id) &&
                    (selected.length >= 4 || c.archived)
                  }
                  onChange={(e) => {
                    setKnown((current) => ({ ...current, [c.id]: c }));
                    setSelected(
                      e.target.checked
                        ? [...selected, c.id]
                        : selected.filter((id) => id !== c.id),
                    );
                  }}
                />
                <div>
                  <strong>{c.title}</strong>
                  <span>
                    {c.archived
                      ? t("Archived — remove from context or restore first")
                      : t("{value0} messages", { value0: c.message_count })}
                  </span>
                </div>
              </label>
            ))
          ) : (
            <div className="context-empty">
              {t(
                "Create another chat to share it here. This conversation stays isolated.",
              )}
            </div>
          )}
          {cursor && (
            <button
              className="button secondary"
              disabled={listing}
              onClick={async () => {
                setListing(true);
                try {
                  const page = await chatApi.page(query, false, cursor);
                  setItems((current) => [
                    ...current,
                    ...page.items.filter(
                      (item) => !current.some((old) => old.id === item.id),
                    ),
                  ]);
                  setCursor(page.next_cursor);
                } catch (cause) {
                  setError(errorMessage(cause));
                } finally {
                  setListing(false);
                }
              }}
            >
              {t("Load more conversations")}
            </button>
          )}
        </div>
        <div className="context-selection">
          <Link2 size={15} />
          {selected.length
            ? t("{value0} shared chat{value1}", {
                value0: selected.length,
                value1: selected.length === 1 ? "" : "s",
              })
            : t("Only this conversation")}
          {selected.length > 0 && (
            <button className="text-button" onClick={() => setSelected([])}>
              {t("Clear selection")}
            </button>
          )}
        </div>
        {error && (
          <p className="error-inline" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button
            className="button secondary"
            disabled={busy}
            onClick={onClose}
          >
            {t("Cancel")}
          </button>
          <button
            className="button primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await onSave({ context_chat_ids: selected });
                onClose();
              } catch (e) {
                setError(errorMessage(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? (
              <LoaderCircle size={15} className="spin" />
            ) : (
              <Save size={15} />
            )}
            {t("Save context")}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function SettingsForm({
  chat,
  model,
  contextOnly = false,
  simple = false,
  disabled = false,
  onSave,
  onClose,
}: {
  chat: Chat;
  model?: TextModel;
  contextOnly?: boolean;
  /** Only the name and the instructions, for people who have not asked for more. */
  simple?: boolean;
  disabled?: boolean;
  onSave: (patch: Partial<Chat>) => Promise<void>;
  onClose: () => void;
}) {
  const [values, setValues] = useState({
    title: chat.title,
    system_prompt: chat.system_prompt,
    temperature: chat.temperature,
    max_tokens: chat.max_tokens,
    context_window: chat.context_window,
    context_mode: chat.context_mode || "auto",
    context_preference: chat.context_preference || "balanced",
    context_target: chat.context_target ?? 65536,
    context_limit: chat.context_limit ?? null,
    auto_compact: chat.auto_compact ?? true,
    memory_reserve_mb: chat.memory_reserve_mb ?? 1024,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <form
      className="chat-settings-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (disabled || busy) return;
        setBusy(true);
        setError("");
        try {
          const {
            title,
            system_prompt,
            temperature,
            max_tokens,
            ...contextValues
          } = values;
          await onSave(
            contextOnly
              ? contextValues
              : { title, system_prompt, temperature, max_tokens },
          );
          onClose();
        } catch (e) {
          setError(errorMessage(e));
        } finally {
          setBusy(false);
        }
      }}
    >
      <fieldset disabled={disabled || busy} className="chat-settings-fields">
        {contextOnly ? (
          <ContextSettings
            modelId={chat.model_id || ""}
            value={values}
            onChange={(next) => setValues({ ...values, ...next })}
          />
        ) : (
          <>
            <label>
              {t("Chat title")}
              <input
                aria-label={t("Chat title")}
                maxLength={100}
                required
                value={values.title}
                onChange={(e) =>
                  setValues({ ...values, title: e.target.value })
                }
              />
            </label>
            <label>
              {t("Instructions for this chat")}
              <textarea
                aria-label={t("Chat instructions")}
                rows={4}
                maxLength={4000}
                value={values.system_prompt}
                onChange={(e) =>
                  setValues({ ...values, system_prompt: e.target.value })
                }
                placeholder={t("How would you like the model to respond?")}
              />
            </label>
            {!simple && (
              <>
                <div className="text-settings-grid">
                  <label>
                    {t("Response length")}
                    <Select
                      value={values.max_tokens}
                      onValueChange={(nextValue) =>
                        setValues({ ...values, max_tokens: Number(nextValue) })
                      }
                    >
                      <option value={256}>{t("Short · 256 tokens")}</option>
                      <option value={512}>{t("Standard · 512 tokens")}</option>
                      <option value={1024}>{t("Long · 1,024 tokens")}</option>
                      <option value={2048}>
                        {t("Extended · 2,048 tokens")}
                      </option>
                      {(model?.execution === "provider" ||
                        model?.backend === "llama.cpp") &&
                        [4096, 8192, 16384, 32768]
                          .filter(
                            (limit) =>
                              limit <= (model.max_output_tokens || 4096),
                          )
                          .map((limit) => (
                            <option key={limit} value={limit}>
                              {limit.toLocaleString(getLocale())}
                              {t(" tokens")}
                            </option>
                          ))}
                    </Select>
                  </label>
                </div>
                <label>
                  {t("Creativity")}{" "}
                  <span className="temperature-value">
                    {values.temperature.toFixed(1)}
                  </span>
                  <input
                    aria-label={t("Creativity")}
                    type="range"
                    min={0}
                    max={1.5}
                    step={0.1}
                    value={values.temperature}
                    disabled={
                      model?.execution === "provider" &&
                      !model.temperature_supported
                    }
                    onChange={(e) =>
                      setValues({
                        ...values,
                        temperature: Number(e.target.value),
                      })
                    }
                  />
                  <span className="field-hint">
                    {model?.execution === "provider" &&
                    !model.temperature_supported
                      ? t(
                          "This API model uses its provider's default creativity setting.",
                        )
                      : t(
                          "Lower is more consistent. Higher gives more varied wording.",
                        )}
                  </span>
                </label>
                <p className="field-hint">
                  {t(
                    "Longer replies use more memory or API tokens. Context capacity and automatic compaction are in Model & memory.",
                  )}
                </p>
              </>
            )}
          </>
        )}
      </fieldset>
      {disabled && (
        <p className="field-hint" role="status">
          {t("Response settings can be changed after the reply finishes.")}
        </p>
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
        <button className="button primary" disabled={busy || disabled}>
          <Save size={15} />
          {t("Save settings")}
        </button>
      </div>
    </form>
  );
}
