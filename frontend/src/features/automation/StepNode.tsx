import { t } from "../../shared/i18n";
import { statusLabel } from "../../shared/lib/status";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Check, LoaderCircle } from "lucide-react";
import { catalog, summary } from "./catalog";
import type { FlowNode } from "./types";

export function StepNode({ data, selected }: NodeProps<FlowNode>) {
  const info = catalog[data.kind];
  const Icon = info.icon;
  return (
    <div
      className={`flow-step ${selected ? "selected" : ""} ${data.status || ""}`}
    >
      {info.input && (
        <Handle
          type="target"
          position={Position.Left}
          aria-label={t("{value0} input", { value0: info.title })}
        />
      )}
      <div className="flow-step-top">
        <span className="flow-step-icon">
          <Icon size={19} />
        </span>
        <span className="flow-port-type">
          {info.input ? t("ACTION") : t("START")}
        </span>
        {data.status === "completed" && <Check size={15} />}
        {data.status === "running" && (
          <LoaderCircle size={15} className="spin" />
        )}
      </div>
      <strong>{info.title}</strong>
      <p>{summary(data.kind, data.config)}</p>
      <div className="flow-step-foot">
        <span>
          {info.output === "models"
            ? t("Models")
            : info.output === "images"
              ? t("Images")
              : t("Prompts")}
        </span>
        <span>{data.status ? statusLabel(data.status) : ""}</span>
      </div>
      <Handle
        type="source"
        position={Position.Right}
        aria-label={t("{value0} output", { value0: info.title })}
      />
    </div>
  );
}
