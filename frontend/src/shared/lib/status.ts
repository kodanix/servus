import { t } from "../i18n";

export function statusLabel(status: string) {
  const labels: Record<string, string> = {
    queued: t("Waiting"),
    running: t("Working"),
    completed: t("Done"),
    failed: t("Did not work"),
    cancelled: t("Stopped"),
    interrupted: t("Interrupted"),
    outcome_unknown: t("Please check"),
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
  return labels[status] || status;
}
