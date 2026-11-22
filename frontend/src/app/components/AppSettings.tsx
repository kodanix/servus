import { useEffect, useRef } from "react";
import { t, matchesSettings } from "../../shared/i18n";
import { LanguageSelect } from "../../shared/i18n/LanguageSelect";
import { Modal } from "../../shared/ui/Modal";
import { ThemeControl } from "../../shared/theme/ThemeControl";
import { DictationSettings } from "../../features/dictation/DictationSettings";
import { ResourceUsageSettings } from "../../features/workspace/ResourceUsageSettings";
import { DesktopQuickCaptureSettings } from "../../features/desktop/DesktopQuickCapture";
import "./settings.css";

export function AppSettings({
  version,
  onClose,
  onAbout,
  initialSection = "",
}: {
  version?: string;
  onClose: () => void;
  onAbout: () => void;
  initialSection?: string;
}) {
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!initialSection) return;
    const sections = content.current?.querySelectorAll<HTMLElement>("section");
    const section = Array.from(sections || []).find((item) =>
      matchesSettings(initialSection, [
        item.dataset.settingsSection || item.textContent || "",
      ]),
    );
    section?.scrollIntoView({ block: "nearest" });
    section
      ?.querySelector<HTMLElement>("button, input")
      ?.focus({ preventScroll: true });
  }, [initialSection]);
  return (
    <Modal
      title={t("Settings")}
      className="app-settings-modal"
      onClose={onClose}
    >
      <div ref={content} className="app-settings-content">
        <section
          className="app-settings-section app-settings-row"
          data-settings-section="Language"
          aria-label={t("Language")}
        >
          <h3>{t("Language")}</h3>
          <LanguageSelect />
        </section>
        <section
          className="app-settings-section app-settings-row"
          data-settings-section="Appearance"
          aria-label={t("Appearance")}
        >
          <h3>{t("Appearance")}</h3>
          <ThemeControl />
        </section>
        <ResourceUsageSettings />
        <DictationSettings />
        {!!window.servusDesktop?.quickCapture && (
          <DesktopQuickCaptureSettings />
        )}
        <section
          className="app-settings-section app-settings-row"
          data-settings-section="About Servus"
          aria-label={t("About Servus")}
        >
          <div className="app-settings-heading">
            <h3>{t("About Servus")}</h3>
            {version && (
              <span className="app-settings-version">
                {t("v")}
                {version}
              </span>
            )}
          </div>
          <button className="button secondary" onClick={onAbout}>
            {t("About & updates")}
          </button>
        </section>
      </div>
    </Modal>
  );
}
