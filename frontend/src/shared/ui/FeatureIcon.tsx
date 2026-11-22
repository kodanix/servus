import {
  Blocks,
  Boxes,
  ChartColumnIncreasing,
  FolderOpen,
  Gauge,
  HardDrive,
  Images,
  Layers3,
  MessagesSquare,
  Workflow,
  ListChecks,
} from "lucide-react";
import "./feature-icon.css";

const icons = {
  chat: [MessagesSquare, "blue"],
  projects: [FolderOpen, "amber"],
  train: [Layers3, "violet"],
  automation: [Workflow, "teal"],
  models: [Boxes, "orange"],
  insights: [ChartColumnIncreasing, "green"],
  extensions: [Blocks, "cyan"],
  storage: [HardDrive, "blue"],
  images: [Images, "violet"],
  compute: [Gauge, "green"],
  tasks: [ListChecks, "cyan"],
} as const;
export type Feature = keyof typeof icons;
export const featureTone = (name: Feature) => icons[name][1];

export function FeatureIcon({
  name,
  size = "small",
}: {
  name: Feature;
  size?: "small" | "medium" | "large";
}) {
  const [Icon, tone] = icons[name];
  return (
    <span
      className={`feature-icon feature-icon-${size}`}
      data-tone={tone}
      aria-hidden="true"
    >
      <Icon strokeWidth={1.8} />
    </span>
  );
}
