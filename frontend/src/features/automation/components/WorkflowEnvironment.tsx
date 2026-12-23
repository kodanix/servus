import { t } from "../../../shared/i18n";
import { useEffect, useState } from "react";
import { FolderOpen, Shield } from "lucide-react";
import { api, errorMessage } from "../../../shared/api/client";

type Environment = {
  mode: string;
  project_id?: string;
  project_name?: string;
  folder?: string;
  status?: string;
  message: string;
};

export function WorkflowEnvironment({
  id,
  enabled,
  onEnable,
  onOpen,
}: {
  id?: string;
  enabled: boolean;
  onEnable: () => void;
  onOpen: (id: string) => void;
}) {
  const [info, setInfo] = useState<Environment>();
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    setInfo(undefined);
    setError("");
    if (id)
      void api<Environment>(`/automations/${id}/environment`)
        .then((value) => {
          if (alive) setInfo(value);
        })
        .catch((e) => {
          if (alive) setError(errorMessage(e));
        });
    return () => {
      alive = false;
    };
  }, [id, enabled]);
  return (
    <details className="flow-environment">
      <summary>
        <Shield size={16} />
        <strong>
          {enabled ? t("Private environment") : t("Legacy workspace settings")}
        </strong>
        <span>
          {info?.project_name ||
            (enabled ? t("Assigned when saved") : t("Isolation available"))}
        </span>
      </summary>
      <div>
        <p>
          {enabled
            ? t(
                "This automation owns a separate code workspace and saves runs in its project. Containers use bounded CPU and memory, without host mounts or network access.",
              )
            : t(
                "Enable a dedicated environment to give this automation its own code workspace. Existing workspace files are not copied.",
              )}
        </p>
        {enabled && (
          <p className="muted">
            {t(
              "Web and download tools run through Servus. Email connectors, desktop widgets and GPU video runtimes are not available yet.",
            )}
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        {info?.folder && <p className="flow-environment-path">{info.folder}</p>}
        {info?.project_id && (
          <button
            className="button secondary"
            onClick={() => onOpen(info.project_id!)}
          >
            <FolderOpen size={15} />
            {t("Open project")}
          </button>
        )}
        {!enabled && (
          <button className="button secondary" onClick={onEnable}>
            {t("Use a private environment")}
          </button>
        )}
      </div>
    </details>
  );
}
