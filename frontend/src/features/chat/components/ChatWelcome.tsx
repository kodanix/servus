import { serverText } from "../../../shared/i18n/messages";
import {
  Download,
  FileSearch,
  FileSpreadsheet,
  FileText,
  Globe,
  ImagePlus,
  Lightbulb,
  LoaderCircle,
} from "lucide-react";
import { useRef } from "react";
import { t } from "../../../shared/i18n";
import { api } from "../../../shared/api/client";
import type { Job } from "../../../shared/api/types";
import { Tile } from "../../../shared/ui/Tile";
import { FILE_TYPES } from "../../files/api";
import type { ChatController } from "../useChatController";

/** An empty chat shows what can be done, in things a person would ask for. */
export function ChatWelcome({ controller }: { controller: ChatController }) {
  const { models, importing, setDraft, composerRef, attachments } = controller;
  const input = useRef<HTMLInputElement>(null);
  if (!models.length)
    return <GetModel controller={controller} job={importing} />;
  const begin = (text: string) => () => {
    setDraft(text);
    const composer = composerRef.current;
    composer?.focus();
    requestAnimationFrame(() =>
      composer?.setSelectionRange(text.length, text.length),
    );
  };
  return (
    <div className="chat-welcome">
      <img className="chat-welcome-mark" src="/mark.png" alt="" />
      <h2>{t("What can I do for you?")}</h2>
      <div className="tile-grid">
        <Tile
          tone="green"
          icon={<FileSpreadsheet />}
          title={t("Make an Excel table")}
          text={t("Budgets, lists, with totals")}
          onClick={begin(t("Make an Excel table for "))}
        />
        <Tile
          tone="violet"
          icon={<ImagePlus />}
          title={t("Draw a picture")}
          text={t("Describe it, get it")}
          onClick={begin(t("Draw a picture of "))}
        />
        <Tile
          tone="cyan"
          icon={<Globe />}
          title={t("Search the web")}
          text={t("News, prices, answers")}
          onClick={begin(t("Search the web for "))}
        />
        <Tile
          tone="blue"
          icon={<FileText />}
          title={t("Write a document")}
          text={t("Letters and texts for Word")}
          onClick={begin(t("Write a Word document about "))}
        />
        <Tile
          tone="rose"
          icon={<FileSearch />}
          title={t("Ask about a file")}
          text={t("PDF, Word, Excel, pictures")}
          onClick={() => input.current?.click()}
        />
        <Tile
          tone="amber"
          icon={<Lightbulb />}
          title={t("Explain something")}
          text={t("In simple words")}
          onClick={begin(t("Explain in simple words: "))}
        />
      </div>
      <input
        ref={input}
        type="file"
        hidden
        multiple
        accept={FILE_TYPES}
        aria-label={t("File to ask about")}
        onChange={(event) => {
          attachments.add(Array.from(event.target.files || []));
          event.target.value = "";
          composerRef.current?.focus();
        }}
      />
    </div>
  );
}

function GetModel({
  controller,
  job,
}: {
  controller: ChatController;
  job?: Job;
}) {
  const { assistantStatus, busy, perform, refresh, setDialog } = controller;
  return (
    <div className="chat-welcome">
      <img className="chat-welcome-mark" src="/mark.png" alt="" />
      <h2>{t("One download and you can start")}</h2>
      <p>
        {t(
          "Servus needs an AI model, about {size} GB. It is free and then works without internet.",
          { size: assistantStatus?.default_model_size_gb || "…" },
        )}
      </p>
      {job ? (
        <div className="get-model-progress" role="status">
          <progress
            max={100}
            value={job.progress}
            aria-label={serverText(job.title)}
          />
          <span>
            <LoaderCircle size={16} className="spin" aria-hidden="true" />
            {t("Downloading: {percent}%", {
              percent: Math.round(job.progress),
            })}
          </span>
        </div>
      ) : (
        <button
          className="button primary large"
          disabled={busy || !assistantStatus}
          onClick={() =>
            void perform(async () => {
              await api("/assistant/setup", {});
              await refresh();
            })
          }
        >
          <Download size={19} />
          {t("Download the recommended model")}
        </button>
      )}
      <div className="chat-welcome-other">
        <button className="text-button" onClick={() => setDialog("models")}>
          {t("I already have a model")}
        </button>
        <button
          className="text-button"
          onClick={() => {
            localStorage.setItem("servus.models.section", "providers");
            controller.onNavigate("models");
          }}
        >
          {t("Use my API key instead")}
        </button>
      </div>
    </div>
  );
}
