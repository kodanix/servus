import { useEffect } from "react";
import { t } from "../../shared/i18n";

/** The desktop window has no system frame. This strip moves it and carries its name. */
export function TitleBar() {
  const custom = !!window.servusDesktop?.titleBar;
  useEffect(() => {
    if (custom) document.documentElement.dataset.titlebar = "custom";
  }, [custom]);
  if (!custom) return null;
  return (
    <div className="titlebar" aria-hidden="true">
      {t("Servus")}
    </div>
  );
}
