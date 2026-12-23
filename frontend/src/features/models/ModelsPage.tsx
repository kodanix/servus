import { AudioLines, Cloud, Image, MessageSquare, Search } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import type { Model } from "../../shared/api/types";
import { t } from "../../shared/i18n";
import { readPreference } from "../../shared/lib/preferences";
import { PageHeader } from "../../shared/ui/PageHeader";
import { Tabs } from "../../shared/ui/Tabs";
import "./catalog/catalog.css";
import { ChatModelsSection } from "./ChatModelsSection";
import "./gallery.css";
import { PictureModelsSection } from "./PictureModelsSection";
import { VoiceModelsSection } from "./VoiceModelsSection";

const ModelDatabase = lazy(() =>
  import("./catalog/ModelDatabase").then((module) => ({
    default: module.ModelDatabase,
  })),
);
const CloudAI = lazy(() =>
  import("./providers/CloudAI").then((module) => ({
    default: module.CloudAI,
  })),
);

const SECTIONS = [
  "chat",
  "installed",
  "voice",
  "providers",
  "database",
] as const;
type Section = (typeof SECTIONS)[number];
const REMEMBERED = "servus.models.section";

export function ModelsPage({
  initialTask = "",
  models,
  onAdd,
  onUpdated,
  onChat,
}: {
  initialTask?: string;
  models: Model[];
  onAdd: () => void;
  onUpdated: () => void;
  onChat: () => void;
}) {
  const [section, setSection] = useState<Section>(() => {
    const saved = readPreference(REMEMBERED) as Section;
    return SECTIONS.includes(saved) ? saved : "chat";
  });
  const tabs = {
    chat: { label: t("Chat"), icon: <MessageSquare size={16} /> },
    installed: { label: t("Pictures"), icon: <Image size={16} /> },
    voice: { label: t("Voice"), icon: <AudioLines size={16} /> },
    providers: { label: t("Cloud AI"), icon: <Cloud size={16} /> },
    database: { label: t("Find more"), icon: <Search size={16} /> },
  };
  return (
    <main className="page models-page">
      <PageHeader title={t("Models")} />
      <Tabs
        label={t("Model sections")}
        idPrefix="models"
        value={section}
        onChange={(next) => {
          setSection(next);
          localStorage.setItem(REMEMBERED, next);
        }}
        items={SECTIONS.map((id) => ({ id, ...tabs[id] }))}
      />
      <div
        key={section}
        className="tab-panel"
        role="tabpanel"
        id={`models-panel-${section}`}
        aria-labelledby={`models-tab-${section}`}
      >
        <Suspense fallback={<p className="muted">{t("Opening…")}</p>}>
          {section === "chat" ? (
            <ChatModelsSection onChat={onChat} onUpdated={onUpdated} />
          ) : section === "installed" ? (
            <PictureModelsSection
              models={models}
              onAdd={onAdd}
              onUpdated={onUpdated}
            />
          ) : section === "voice" ? (
            <VoiceModelsSection />
          ) : section === "providers" ? (
            <CloudAI onChat={onChat} />
          ) : (
            <ModelDatabase initialTask={initialTask} />
          )}
        </Suspense>
      </div>
    </main>
  );
}
