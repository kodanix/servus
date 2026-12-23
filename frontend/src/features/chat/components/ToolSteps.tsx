import { Check, ChevronRight, CircleAlert } from "lucide-react";
import { useState } from "react";
import { t } from "../../../shared/i18n";
import { serverText } from "../../../shared/i18n/messages";
import { useAdvancedFeatures } from "../../../shared/lib/advancedFeatures";
import { toolStep } from "../../../shared/lib/tool-steps";
import type { Job } from "../../../shared/api/types";
import type { ToolAction } from "../types";

/** The steps behind an answer. The current one is always visible; finished ones fold away. */
export function ToolSteps({
  actions,
  pending,
  job,
}: {
  actions: ToolAction[];
  pending: boolean;
  job?: Job;
}) {
  const [open, setOpen] = useState(false);
  const advanced = useAdvancedFeatures();
  const last = actions[actions.length - 1];
  const foldable = actions.length > 1 || advanced;
  const shown = open ? actions : [last];
  return (
    <div
      className="tool-steps"
      role="group"
      aria-label={t("What the assistant did")}
    >
      <ol>
        {shown.map((action) => (
          <Step
            key={action.id}
            action={action}
            details={open && advanced}
            running={pending && action.status === "running"}
            job={job}
          />
        ))}
      </ol>
      {foldable && (
        <button
          className="tool-steps-toggle"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <ChevronRight size={14} aria-hidden="true" />
          {open
            ? t("Show less")
            : actions.length > 1
              ? t("All {count} steps", { count: actions.length })
              : t("Details")}
        </button>
      )}
    </div>
  );
}

function Step({
  action,
  running,
  details,
  job,
}: {
  action: ToolAction;
  running: boolean;
  details: boolean;
  job?: Job;
}) {
  const {
    icon: Icon,
    doing,
    done,
    detail,
  } = toolStep(action.tool, action.arguments);
  const failed = !["running", "completed", "queued"].includes(action.status);
  return (
    <li
      className="tool-step"
      data-status={running ? "running" : failed ? "failed" : "completed"}
    >
      <span className="tool-step-icon" aria-hidden="true">
        <Icon size={15} />
      </span>
      <span className="tool-step-text">
        <strong>{running ? doing : failed ? doing : done}</strong>
        {detail && <span title={detail}>{detail}</span>}
        {failed && action.error && <em>{serverText(action.error)}</em>}
      </span>
      {!running &&
        (failed ? (
          <CircleAlert size={15} aria-label={t("Did not work")} />
        ) : (
          <Check size={15} aria-label={t("Done")} />
        ))}
      {running && !!job && job.progress > 0 && job.progress < 100 && (
        <span className="tool-step-progress">
          <span
            className="progress-track"
            role="progressbar"
            aria-label={doing}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(job.progress)}
          >
            <span style={{ width: `${job.progress}%` }} />
          </span>
          <small>
            {serverText(job.message)} <b>{Math.round(job.progress)}%</b>
          </small>
        </span>
      )}
      {details && (
        <pre>
          {JSON.stringify(
            {
              tool: action.tool,
              arguments: action.arguments,
              result: action.result,
            },
            null,
            2,
          )}
        </pre>
      )}
    </li>
  );
}
