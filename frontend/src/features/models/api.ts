import { t } from "../../shared/i18n";
import { api } from "../../shared/api/client";
import { ggufConfig } from "../../shared/lib/model-memory";
import type {
  ModelResponse,
  TextModelResponse,
} from "../../shared/api/generated";
import {
  optionalNumber,
  optionalText,
  record,
  text,
} from "../../shared/api/normalize";
import type { Model } from "../../shared/api/types";
import type { TextModel } from "../chat/types";

export function normalizeImageModel(value: ModelResponse): Model {
  if (
    value.family !== "sd" &&
    value.family !== "sdxl" &&
    value.family !== "flux"
  )
    throw new Error(
      t("Unsupported image model family: {value0}", { value0: value.family }),
    );
  const groups = Array.isArray(value.auto_groups)
    ? value.auto_groups.map(record)
    : [];
  return {
    ...value,
    family: value.family,
    license: text(value.license, t("Not specified")),
    repo: value.repo ?? null,
    source: text(value.source),
    labels: (value.labels ?? []).map((label) => ({
      ...label,
      name: label.name,
      category: label.category,
      source: label.source,
    })),
    base_model_id: optionalText(value.base_model_id),
    auto_groups: groups.map((group) => ({
      ...group,
      id: text(group.id),
      name: text(group.name),
      dimension: text(group.dimension),
      reason: text(group.reason),
    })),
  };
}
export function normalizeTextModel(value: TextModelResponse): TextModel {
  return {
    ...value,
    family: text(value.family),
    size_bytes: optionalNumber(value.size_bytes) ?? null,
    license: text(value.license, t("Not specified")),
    repo: value.repo ?? null,
    source: text(value.source),
    runtime_config: value.runtime_config
      ? ggufConfig(value.runtime_config)
      : null,
  };
}
export const modelsApi = {
  images: async () =>
    (await api<ModelResponse[]>("/models")).map(normalizeImageModel),
  text: async () =>
    (await api<TextModelResponse[]>("/text/models")).map(normalizeTextModel),
};
