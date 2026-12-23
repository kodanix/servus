const KEY = "servus.text.model";

export const rememberModel = (id: string) => localStorage.setItem(KEY, id);

export const rememberedModel = () => localStorage.getItem(KEY) || "";

/** The model a person last chose, or the suggested one: a newly downloaded model never takes over by itself. */
export function usualModel(
  models: { id: string }[],
  chosen: string,
  suggested?: string | null,
) {
  return (
    [chosen, suggested].find((id) => models.some((model) => model.id === id)) ||
    models[0]?.id ||
    ""
  );
}
