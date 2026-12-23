import { friendlyModelName } from "../../shared/lib/modelNames";
import { serverText } from "../../shared/i18n/messages";
import { t } from "../../shared/i18n";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  HardDrive,
  LoaderCircle,
  MessageSquare,
} from "lucide-react";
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
const size = formatBytes;
/** "Qwen3-4B-GGUF" -> "Qwen3 4B": file-format suffixes mean nothing to most people. */
const displayName = friendlyModelName;
const summary = (repo: string) =>
  /\b4B\b/.test(repo)
    ? t("Best answers. Uses more memory.")
    : /1\.7B/.test(repo)
      ? t("Balanced speed and answer quality.")
      : t("Fastest and lightest. Simpler answers.");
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
  return (
    <Modal
      title={ready ? t("Your first model is ready") : t("Welcome to Servus")}
      onClose={() => {
        if (!running && !busy) void run(() => finish(false));
      }}
    >
      <div className="desktop-welcome">
        <div className="desktop-welcome-intro">
          <div className="desktop-welcome-mark">
            {ready ? (
              <CheckCircle2 size={32} />
            ) : (
              <img src="/mark.png" alt="" />
            )}
          </div>
          <p className="desktop-lead">
            {ready
              ? t(
                  "We downloaded your model and checked that it can reply. Your workspace is ready.",
                )
              : t(
                  "Your own AI, on your computer. Start with a model recommended for your hardware.",
                )}
          </p>
        </div>
        <ol className="desktop-setup-steps" aria-label={t("Setup progress")}>
          {[
            t("Choose a model"),
            t("Download & check"),
            t("Start chatting"),
          ].map((step, index) => {
            const current = ready ? 2 : running || setup.job ? 1 : 0;
            return (
              <li
                key={step}
                aria-current={index === current ? "step" : undefined}
                className={index < current ? "is-complete" : ""}
              >
                <span>{index < current ? <Check size={13} /> : index + 1}</span>
                {step}
              </li>
            );
          })}
        </ol>
        {!ready && (
          <div className="desktop-model-card">
            <span className="desktop-eyebrow">
              {small
                ? t("Smaller download")
                : t("Recommended for this computer")}
            </span>
            <strong>{displayName(model.name)}</strong>
            <p className="field-hint">{summary(model.repo)}</p>
            {model.unfiltered && (
              <p className="field-hint">
                {t(
                  "This model has no content filter: it does not refuse requests. Answers can be blunt, wrong or unsuitable for children. You can switch to a filtered model later under Models.",
                )}
              </p>
            )}
            <div className="desktop-model-facts">
              <span>
                <Download size={15} />
                {size(model.size_bytes)}
                {t(" download")}
              </span>
              <span>
                <MessageSquare size={15} />
                {t("Local chat")}
              </span>
              <span title={t("Apache 2.0 license")}>{t("Free to use")}</span>
            </div>
            {!running && setup.smaller.repo !== setup.recommended.repo && (
              <label className="desktop-toggle">
                <input
                  type="checkbox"
                  checked={small}
                  disabled={busy}
                  onChange={(e) => setSmall(e.target.checked)}
                />
                {t("Use the smaller model for a lighter start")}
              </label>
            )}
            {!running && setup.smaller.repo !== setup.recommended.repo && (
              <p className="field-hint desktop-model-alternative">
                {small
                  ? t("Recommended option: {value0}", {
                      value0: displayName(setup.recommended.name),
                    })
                  : t("Lighter option: {value0}", {
                      value0: displayName(setup.smaller.name),
                    })}{" "}
                ·{" "}
                {size(
                  small
                    ? setup.recommended.size_bytes
                    : setup.smaller.size_bytes,
                )}
              </p>
            )}
          </div>
        )}
        {running && (
          <div className="desktop-setup-progress" role="status">
            <LoaderCircle className="spin" size={18} />
            <span>
              {t(setup.job?.message || "Preparing your first model…")}
            </span>
            <progress
              aria-label={t("Model setup")}
              max={100}
              value={Math.min(100, setup.job?.progress || 0)}
            />
          </div>
        )}
        {!running &&
          setup.job &&
          ["failed", "cancelled", "outcome_unknown"].includes(
            setup.job.status,
          ) && (
            <p role="alert" className="error-inline">
              {serverText(setup.job.error || "") || setup.job.message}
            </p>
          )}
        {error && (
          <p role="alert" className="error-inline">
            {error}
          </p>
        )}
        {!ready && (
          <details className="desktop-storage">
            <summary>
              <HardDrive size={16} />
              {t("Storage · ")}
              {size(setup.free_bytes)}
              {t(" available")}
            </summary>
            <p>
              {t(
                "Models and conversations stay on this computer. Application updates keep them.",
              )}
            </p>
            <code>{setup.data_dir}</code>
            <button
              className="text-button"
              onClick={() =>
                void run(async () => {
                  await window.servusDesktop?.openData();
                })
              }
            >
              {t("Open data folder")}
            </button>
          </details>
        )}
        <div className="desktop-actions">
          {ready ? (
            <button
              className="button primary"
              disabled={busy}
              onClick={() => void run(() => finish(true))}
            >
              {t("Start chatting ")}
              <ArrowRight size={17} />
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
              {t("Cancel setup")}
            </button>
          ) : (
            <button
              className="button primary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await api("/onboarding/start", { small });
                  setSetup(await api<Setup>("/onboarding"));
                })
              }
            >
              <Download size={17} />
              {setup.job ? t("Retry setup") : t("Download and set up")}
            </button>
          )}
          {!running && !ready && (
            <button
              className="text-button"
              disabled={busy}
              onClick={() => void run(() => finish(false))}
            >
              {t("I’ll bring my own model")}
            </button>
          )}
        </div>
        <p className="field-hint">
          {t(
            "You can change models later. The assistant can search the web and use the app; switch it off in any chat with the Assistant switch.",
          )}
        </p>
      </div>
    </Modal>
  );
}
