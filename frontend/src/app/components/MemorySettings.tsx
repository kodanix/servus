import { Brain, Plus, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "../../shared/api/client";
import { t } from "../../shared/i18n";

type Memory = { id: string; text: string };

/** What Servus remembers about the person in every chat. They can add and remove each line. */
export function MemorySettings() {
  const [memories, setMemories] = useState<Memory[] | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setMemories(await api<Memory[]>("/memories"));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);
  useEffect(() => void load(), [load]);
  async function run(action: () => Promise<unknown>) {
    setError("");
    try {
      await action();
      await load();
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  return (
    <>
      <p className="settings-intro">
        {t(
          "Servus keeps these in mind in every chat. Say “remember that…” in a chat, or add one here.",
        )}
      </p>
      <form
        className="inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          void run(async () => {
            await api("/memories", { text: text.trim() });
            setText("");
          });
        }}
      >
        <input
          aria-label={t("Something to remember")}
          placeholder={t("I like short answers")}
          maxLength={500}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <button className="button primary" disabled={!text.trim()}>
          <Plus size={16} />
          {t("Add")}
        </button>
      </form>
      {error && (
        <p className="error-inline" role="alert">
          {error}
        </p>
      )}
      {!!memories?.length && (
        <ul className="memory-list">
          {memories.map((memory) => (
            <li key={memory.id}>
              <span>{memory.text}</span>
              <button
                className="icon-button"
                aria-label={t("Forget {value0}", { value0: memory.text })}
                title={t("Forget")}
                onClick={() =>
                  void run(() =>
                    api(`/memories/${memory.id}`, undefined, "DELETE"),
                  )
                }
              >
                <X size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {memories && !memories.length && (
        <p className="settings-empty">
          <Brain size={20} aria-hidden="true" />
          {t("Nothing remembered yet.")}
        </p>
      )}
    </>
  );
}
