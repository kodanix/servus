import { friendlyModelName } from "../../shared/lib/modelNames";
import { serverText } from "../../shared/i18n/messages";
import { t } from "../../shared/i18n";
import { useEffect, useState } from "react";
import { Download, LoaderCircle } from "lucide-react";
import { api, errorMessage } from "../../shared/api/client";
import { Modal } from "../../shared/ui/Modal";
import { formatBytes } from "../../shared/lib/format";
import { selectChat } from "../chat/selectedChat";
import "./bridge";
import "./desktop.css";

interface Starter {
  name: string;
  size_bytes: number;
  repo: string;
  unfiltered?: boolean;
}
interface Setup {
  needs_setup: boolean;
  completed: boolean;
  model_id: string | null;
  recommended: Starter;
  smaller: Starter;
  free_bytes: number;
  data_dir: string;
  job: {
    id: string;
    status: string;
    progress: number;
    message?: string;
    error?: string;
  } | null;
}
/** "Qwen3-4B-GGUF" -> "Qwen3 4B": file-format suffixes mean nothing to most people. */
const displayName = friendlyModelName;
const active = (state: Setup | null) =>
  !!state?.job &&
  ["running", "queued", "reconciling"].includes(state.job.status);

export function DesktopWelcome({ onDone }: { onDone: () => void }) {
  const [setup, setSetup] = useState<Setup | null>(null);
  const [open, setOpen] = useState(false);
  const [small, setSmall] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  useEffect(() => {
    if (!window.servusDesktop) return;
    let live = true;
    setOpen(true);
    setError("");
    void api<Setup>("/onboarding")
      .then((value) => {
        if (live) {
          setSetup(value);
          setOpen(value.needs_setup);
        }
      })
      .catch((e) => {
        if (live) setError(errorMessage(e));
      });
    return () => {
      live = false;
    };
  }, [loadAttempt]);
  useEffect(() => {
    if (!open || !setup) return;
    let live = true;
    const timer = setInterval(
      () =>
        void api<Setup>("/onboarding")
          .then((value) => {
            if (live) setSetup(value);
          })
          .catch((e) => {
            if (live) setError(errorMessage(e));
          }),
      1500,
    );
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [open, !!setup]);
  if (!open) return null;
  if (!setup)
    return (
      <Modal title={t("Welcome to Servus")} onClose={() => setOpen(false)}>
        {error ? (
          <div className="form-stack">
            <p className="error-inline" role="alert">
              {t("Setup could not be loaded. ")}
              {error}
            </p>
            <button
              className="button primary"
              onClick={() => setLoadAttempt((attempt) => attempt + 1)}
            >
              {t("Try again")}
            </button>
          </div>
        ) : (
          <span role="status" aria-label={t("Loading setup")}>
            <LoaderCircle className="spin" size={22} />
          </span>
        )}
      </Modal>
    );
  const running = active(setup);
  const ready =
    setup.completed && setup.model_id && setup.job?.status === "completed";
  const model = small ? setup.smaller : setup.recommended;
  async function run(action: () => Promise<void>) {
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
  async function finish(chat: boolean) {
    if (chat && setup?.model_id) {
      const created = await api<{ id: string }>("/text/chats", {
        model_id: setup.model_id,
        title: t("New chat"),
      });
      selectChat(created.id);
      localStorage.setItem("servus.text.model", setup.model_id);
    }
    await api("/onboarding/complete", {});
    setOpen(false);
    onDone();
  }
  const failed =
    !running &&
    setup.job &&
    ["failed", "cancelled", "outcome_unknown"].includes(setup.job.status);
  const choices = [
    { small: false, starter: setup.recommended },
    { small: true, starter: setup.smaller },
  ].filter(
    (choice) => !choice.small || setup.smaller.repo !== setup.recommended.repo,
  );
  return (
    <Modal
      title={ready ? t("All set!") : t("Hello! I’m Servus.")}
      className="welcome-modal"
      onClose={() => {
        if (!running && !busy) void run(() => finish(false));
      }}
    >
      <div className="desktop-welcome">
        <img
          className={`welcome-mascot ${running ? "is-working" : ""}`}
          src="/mascot.png"
          alt=""
        />
        <p className="desktop-lead">
          {ready
            ? t("Ask me anything, in your own words.")
            : running
              ? t(
                  "I’m getting ready. You can leave this open and do something else.",
                )
              : t(
                  "I live on your computer and help you write, make pictures, work with files and look things up. First I need to download my brain.",
                )}
        </p>
        {!ready && !running && (
          <div
            className="welcome-choices"
            role="radiogroup"
            aria-label={t("Choose a model")}
          >
            {choices.map(({ small: value, starter }) => (
              <label key={starter.repo}>
                <input
                  type="radio"
                  name="starter"
                  checked={small === value}
                  disabled={busy}
                  onChange={() => setSmall(value)}
                />
                <span>
                  <strong>
                    {value ? t("Small and quick") : t("Best for this computer")}
                  </strong>
                  <small>
                    {t("{name}, {size} to download", {
                      name: displayName(starter.name),
                      size: formatBytes(starter.size_bytes),
                    })}
                  </small>
                </span>
              </label>
            ))}
          </div>
        )}
        {running && (
          <div className="desktop-setup-progress" role="status">
            <progress
              aria-label={t("Getting ready")}
              max={100}
              value={Math.min(100, setup.job?.progress || 0)}
            />
            <span>{serverText(setup.job?.message || "")}</span>
          </div>
        )}
        {failed && (
          <p role="alert" className="error-inline">
            {serverText(setup.job?.error || "") || setup.job?.message}
          </p>
        )}
        {error && (
          <p role="alert" className="error-inline">
            {error}
          </p>
        )}
        <div className="desktop-actions">
          {ready ? (
            <button
              className="button primary"
              disabled={busy}
              onClick={() => void run(() => finish(true))}
            >
              {t("Start chatting")}
            </button>
          ) : running ? (
            <button
              className="button secondary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await api(`/jobs/${setup.job?.id}/cancel`, {});
                  setSetup(await api<Setup>("/onboarding"));
                })
              }
            >
              {t("Cancel")}
            </button>
          ) : (
            <>
              <button
                className="button primary"
                disabled={busy}
                autoFocus
                onClick={() =>
                  void run(async () => {
                    await api("/onboarding/start", { small });
                    setSetup(await api<Setup>("/onboarding"));
                  })
                }
              >
                <Download size={18} />
                {setup.job ? t("Try again") : t("Download and start")}
              </button>
              <button
                className="text-button"
                disabled={busy}
                onClick={() => void run(() => finish(false))}
              >
                {t("Skip, I have my own model or key")}
              </button>
            </>
          )}
        </div>
        {!ready && model.unfiltered && (
          <p className="field-hint">
            {t(
              "This model has no content filter: it does not refuse requests. Answers can be blunt, wrong or unsuitable for children. You can choose another one later under Models.",
            )}
          </p>
        )}
      </div>
    </Modal>
  );
}
