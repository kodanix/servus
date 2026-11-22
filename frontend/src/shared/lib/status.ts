import { getLocale, t } from "../i18n";

export function statusLabel(status: string) {
  const labels: Record<string, string> = {
    queued: t("Queued"),
    running: t("Running"),
    completed: t("Completed"),
    failed: t("Failed"),
    cancelled: t("Cancelled"),
    interrupted: t("Interrupted"),
    outcome_unknown: t("Check outcome"),
    pending: t("Pending"),
    ready: t("Ready"),
    stopped: t("Stopped"),
    enabled: t("Enabled"),
    disabled: t("Disabled"),
    preparing: t("Preparing…"),
    paused: t("Paused"),
    starting: t("Starting…"),
    stopping: t("Stopping…"),
    downloading: t("Downloading…"),
    scanning: t("Scanning…"),
    awaiting_approval: t("Waiting for approval"),
    not_prepared: t("Not prepared"),
    available: t("Available"),
    unavailable: t("Unavailable"),
  };
  return getLocale() === "en" ? status : labels[status] || status;
}
