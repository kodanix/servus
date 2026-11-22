import type { GgufSettings } from "../api/generated";

export type GgufConfig = Required<GgufSettings>;
export const defaultGgufConfig: GgufConfig = {
  context_window: 8192,
  gpu_layers: -1,
  threads: 0,
};
export function ggufConfig(value: GgufSettings): GgufConfig {
  return { ...defaultGgufConfig, ...value };
}
