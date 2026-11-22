import { api } from "../../shared/api/client";
import type {
  OutputResponse,
  ProjectResponse,
} from "../../shared/api/generated";
import { optionalNumber, record, text } from "../../shared/api/normalize";
import { type Generation, type Output } from "../../shared/api/types";

export function generationDraft(
  value: ProjectResponse["draft"],
): Partial<Generation> {
  const source = record(value),
    draft: Partial<Generation> = {};
  for (const key of ["model_id", "prompt", "negative_prompt"] as const)
    if (typeof source[key] === "string") draft[key] = source[key];
  if (
    source.aspect === "square" ||
    source.aspect === "landscape" ||
    source.aspect === "portrait"
  )
    draft.aspect = source.aspect;
  if (
    source.quality === "quick" ||
    source.quality === "balanced" ||
    source.quality === "best"
  )
    draft.quality = source.quality;
  for (const key of ["count", "lora_strength"] as const)
    if (typeof source[key] === "number") draft[key] = source[key];
  if (source.seed === null || typeof source.seed === "number")
    draft.seed = source.seed;
  if (source.lora_id === null || typeof source.lora_id === "string")
    draft.lora_id = source.lora_id;
  return draft;
}
export function normalizeOutput(value: OutputResponse): Output {
  const settings = record(value.settings);
  return {
    ...value,
    favorite: value.favorite ?? false,
    prompt: text(value.prompt),
    negative_prompt: text(value.negative_prompt),
    model_name: text(value.model_name),
    seed: optionalNumber(value.seed) ?? null,
    seconds: optionalNumber(value.seconds) ?? null,
    settings: {
      ...settings,
      width: optionalNumber(settings.width) ?? null,
      height: optionalNumber(settings.height) ?? null,
      num_inference_steps: optionalNumber(settings.num_inference_steps) ?? null,
      guidance_scale: optionalNumber(settings.guidance_scale) ?? null,
    },
    request:
      value.request && Object.keys(generationDraft(value.request)).length
        ? generationDraft(value.request)
        : null,
  };
}
export const imagesApi = {
  list: async (projectId: string) =>
    (await api<OutputResponse[]>(`/projects/${projectId}/outputs`)).map(
      normalizeOutput,
    ),
  favorite: async (id: string, favorite: boolean) =>
    normalizeOutput(
      await api<OutputResponse>(`/outputs/${id}/favorite`, { favorite }, "PUT"),
    ),
};
