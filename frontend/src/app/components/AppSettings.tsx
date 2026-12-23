import {
  Brain,
  Cpu,
  FolderOpen,
  HardDrive,
  Mic,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { DesktopQuickCaptureSettings } from "../../features/desktop/DesktopQuickCapture";
import { DesktopUpdates } from "../../features/desktop/DesktopUpdates";
import { DictationSettings } from "../../features/dictation/DictationSettings";
import { SharedFolderList } from "../../features/folders/SharedFolders";
import { ResourceUsageSettings } from "../../features/workspace/ResourceUsageSettings";
import { RuntimePanel } from "../../features/workspace/RuntimePanel";
import { StorageTools } from "../../features/workspace/StorageTools";
import { t } from "../../shared/i18n";
import { LanguageSelect } from "../../shared/i18n/LanguageSelect";
import {
  setAdvancedFeatures,
  useAdvancedFeatures,
} from "../../shared/lib/advancedFeatures";
import { ThemeControl } from "../../shared/theme/ThemeControl";
import { Modal } from "../../shared/ui/Modal";
import { SettingRow, SwitchRow } from "../../shared/ui/SettingRow";
import { MemorySettings } from "./MemorySettings";
import "./settings.css";

export type SettingsSection =
  | "general"
  | "memory"
  | "folders"
  | "voice"
  | "performance"
  | "storage"
  | "about";

/** Every kind of setting has its own named place. Nothing is hidden below a long scroll. */
export function AppSettings({
  version,
  onClose,
  initialSection = "general",
}: {
  version?: string;
  onClose: () => void;
  initialSection?: SettingsSection;
}) {
  const [section, setSection] = useState(initialSection);
  const places: { id: SettingsSection; label: string; icon: ReactNode }[] = [
    { id: "general", label: t("General"), icon: <SlidersHorizontal /> },
    { id: "memory", label: t("Memory"), icon: <Brain /> },
    { id: "folders", label: t("Folders"), icon: <FolderOpen /> },
    { id: "voice", label: t("Voice"), icon: <Mic /> },
    { id: "performance", label: t("Performance"), icon: <Cpu /> },
    { id: "storage", label: t("Storage"), icon: <HardDrive /> },
    { id: "about", label: t("Updates"), icon: <RefreshCw /> },
  ];
  const current = places.find((place) => place.id === section)!;
  return (
    <Modal title={t("Settings")} className="settings-modal" onClose={onClose}>
      <div className="settings-layout">
        <nav aria-label={t("Settings sections")}>
          {places.map((place) => (
            <button
              key={place.id}
              className={`nav-item ${place.id === section ? "active" : ""}`}
              aria-current={place.id === section ? "page" : undefined}
              onClick={() => setSection(place.id)}
            >
              {place.icon}
              {place.label}
            </button>
          ))}
        </nav>
        <section
          key={section}
          className="settings-content tab-panel"
          aria-label={current.label}
        >
          <h3>{current.label}</h3>
          {section === "general" ? (
            <GeneralSettings />
          ) : section === "memory" ? (
            <MemorySettings />
          ) : section === "folders" ? (
            <SharedFolderList />
          ) : section === "voice" ? (
            <DictationSettings />
          ) : section === "performance" ? (
            <>
              <ResourceUsageSettings />
              <RuntimePanel />
            </>
          ) : section === "storage" ? (
            <StorageTools />
          ) : (
            <About version={version} />
          )}
        </section>
      </div>
    </Modal>
  );
}

function GeneralSettings() {
  const advanced = useAdvancedFeatures();
  return (
    <>
      <SettingRow title={t("Language")}>
        <LanguageSelect />
      </SettingRow>
      <SettingRow title={t("Appearance")}>
        <ThemeControl />
      </SettingRow>
      {!!window.servusDesktop?.quickCapture && <DesktopQuickCaptureSettings />}
      <SwitchRow
        title={t("Show expert options")}
        text={t(
          "Adds technical details and tools for code. Most people do not need them.",
        )}
        checked={advanced}
        onChange={setAdvancedFeatures}
      />
    </>
  );
}

function About({ version }: { version?: string }) {
  return (
    <div className="about-servus">
      {window.servusDesktop ? (
        <DesktopUpdates />
      ) : (
        <p>{t("Servus {version}", { version: version || "" })}</p>
      )}
      <div className="about-card">
        <img src="/mascot.png" alt="" width={96} />
        <div>
          <strong>{t("Free and open source")}</strong>
          <p>
            {t(
              "Servus is Latin for “servant”. Your chats, files and pictures stay on this computer.",
            )}
          </p>
          <a
            href="https://github.com/kodanix/servus"
            target="_blank"
            rel="noreferrer"
          >
            {t("Servus on GitHub")}
          </a>
        </div>
      </div>
    </div>
  );
}
