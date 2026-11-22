import { useState } from "react";
import { BookmarkPlus } from "lucide-react";
import { api, errorMessage } from "../../../shared/api/client";
import { Modal } from "../../../shared/ui/Modal";
import { Select } from "../../../shared/ui/Select";
import { t } from "../../../shared/i18n";

export function SaveTaskButton({
  chatId,
  messageId,
  onOpen,
}: {
  chatId: string;
  messageId: string;
  onOpen: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [projects, setProjects] = useState<
    { id: string; name: string; archived: boolean }[]
  >([]);
  const [project, setProject] = useState("");
  const [name, setName] = useState(t("Saved conversation task"));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function show() {
    setOpen(true);
    setError("");
    try {
      const values = (
        await api<{ id: string; name: string; archived: boolean }[]>(
          "/projects",
        )
      ).filter((p) => !p.archived);
      setProjects(values);
      setProject(values[0]?.id || "");
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  return (
    <>
      <button
        className="icon-button"
        aria-label={t("Save as task")}
        title={t("Save as task")}
        onClick={() => void show()}
      >
        <BookmarkPlus size={14} />
      </button>
      {open && (
        <Modal title={t("Save as task")} onClose={() => setOpen(false)}>
          <p>
            {t(
              "Reuse this request and model in a project. Review inputs and scheduling before running it again.",
            )}
          </p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError("");
              try {
                const task = await api<{ id: string }>("/tasks/from-chat", {
                  chat_id: chatId,
                  message_id: messageId,
                  project_id: project,
                  name,
                });
                localStorage.setItem("servus.open.task", task.id);
                setOpen(false);
                onOpen();
              } catch (err) {
                setError(errorMessage(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              {t("Task name")}
              <input
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              {t("Project")}
              <Select value={project} onValueChange={setProject}>
                {!projects.length && (
                  <option value="">{t("Create a project first")}</option>
                )}
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </label>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button className="button primary" disabled={busy || !project}>
              {t("Save task")}
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}
