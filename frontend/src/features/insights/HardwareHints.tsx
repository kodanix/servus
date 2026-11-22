import { t } from "../../shared/i18n";
import { useEffect, useState } from "react";
import { api } from "../../shared/api/client";

export function HardwareHints({
  modelId,
  kind,
}: {
  modelId: string;
  kind: "text" | "image";
}) {
  const [warnings, setWarnings] = useState<string[]>([]);
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    let alive = true;
    setDismissed(false);
    setWarnings([]);
    if (modelId)
      void api<{ warnings: string[] }>(
        "/insights/warnings/" + modelId + "?kind=" + kind,
      )
        .then((result) => {
          if (alive) setWarnings(result.warnings);
        })
        .catch(() => {});
    return () => {
      alive = false;
    };
  }, [modelId, kind]);
  if (dismissed || !warnings.length) return null;
  return (
    <aside className="hardware-hints" role="status">
      <div>
        <strong>{t("Hardware hint")}</strong>
        {warnings.map((w, i) => (
          <p key={i}>{t(w)}</p>
        ))}
      </div>
      <button className="text-button" onClick={() => setDismissed(true)}>
        {t("Dismiss")}
      </button>
    </aside>
  );
}
