import { t } from "../../shared/i18n";
import { MessageSquare, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { formatBytes } from "../../shared/lib/format";
import { useAdvancedFeatures } from "../../shared/lib/advancedFeatures";
import { friendlyModelName } from "../../shared/lib/modelNames";
import { TextModelsDialog } from "../chat/TextModelsDialog";
import type { TextModel } from "../chat/types";
import { modelsApi } from "./api";
import { ChatModelGallery } from "./ChatModelGallery";

/** The Models page tab for chat models: what is installed, and tested models to add. */
export function ChatModelsSection({
  onChat,
  onUpdated,
}: {
  onChat: () => void;
  onUpdated: () => void;
}) {
  const advanced = useAdvancedFeatures();
  const [models, setModels] = useState<TextModel[]>([]);
  const [adding, setAdding] = useState(false);
  const load = useCallback(async () => {
    setModels(
      (await modelsApi.text().catch(() => [])).filter(
        (model) => model.execution !== "provider",
      ),
    );
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const changed = () => {
    void load();
    onUpdated();
  };
  const chatWith = (id: string) => {
    localStorage.setItem("servus.text.model", id);
    onChat();
  };
  return (
    <>
      {!!models.length && (
        <section
          className="chat-models-section"
          aria-label={t("Chat models on this computer")}
        >
          <div className="section-heading">
            <h2>
              {t("On this computer")} <span>{models.length}</span>
            </h2>
          </div>
          <div className="model-list">
            {models.map((model) => (
              <div className="model-row" key={model.id}>
                <div className="model-icon">
                  <MessageSquare size={19} />
                </div>
                <div className="model-row-title">
                  <h3 title={model.name}>{friendlyModelName(model.name)}</h3>
                  <p>
                    {[
                      model.size_bytes ? formatBytes(model.size_bytes) : "",
                      t("Runs offline"),
                      advanced ? model.license : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <button
                  className="button secondary"
                  onClick={() => chatWith(model.id)}
                  aria-label={t("Chat with {value0}", {
                    value0: friendlyModelName(model.name),
                  })}
                >
                  <MessageSquare size={14} />
                  {t("Chat")}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
      <section
        className="chat-models-section"
        aria-label={t("Recommended chat models")}
      >
        <div className="section-heading">
          <h2>{t("Free models you can add")}</h2>
        </div>
        <p className="chat-models-intro">
          {t(
            "Each model is a free download from its original maker and has been tested with Servus. Press Download and it is saved on your computer. After that it works without internet and nothing you type leaves your computer.",
          )}
        </p>
        <ChatModelGallery onChanged={changed} hideInstalled />
      </section>
      <div className="chat-models-other">
        <div>
          <strong>{t("Looking for a different model?")}</strong>
          {t(
            "Add any compatible model from Hugging Face or from a file you already have.",
          )}
        </div>
        <button className="button secondary" onClick={() => setAdding(true)}>
          <Plus size={15} />
          {t("Add another model")}
        </button>
      </div>
      {adding && (
        <TextModelsDialog
          models={[]}
          gallery={false}
          onClose={() => setAdding(false)}
          onUse={() => undefined}
          onImported={changed}
        />
      )}
    </>
  );
}
