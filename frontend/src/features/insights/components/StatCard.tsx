import { t } from "../../../shared/i18n";
import { ArrowUpRight } from "lucide-react";
import { FeatureIcon, type Feature } from "../../../shared/ui/FeatureIcon";

export function StatCard({
  icon,
  label,
  value,
  detail,
  action,
  onClick,
}: {
  icon: Feature;
  label: string;
  value: string;
  detail: string;
  action: string;
  onClick: () => void;
}) {
  return (
    <button
      className="stat-card"
      onClick={onClick}
      aria-label={t("{value0}: {value1}, {value2}. {value3}", {
        value0: action,
        value1: label,
        value2: value,
        value3: detail,
      })}
    >
      <span className="stat-card-heading">
        <FeatureIcon name={icon} size="medium" />
        <span>{label}</span>
        <ArrowUpRight
          size={16}
          className="stat-card-arrow"
          aria-hidden="true"
        />
      </span>
      <strong key={value} className="stat-value">
        {value}
      </strong>
      <small>{detail}</small>
    </button>
  );
}
