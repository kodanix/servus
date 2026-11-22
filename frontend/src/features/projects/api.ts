import { api } from "../../shared/api/client";
import type { ProjectResponse } from "../../shared/api/generated";
import type { Project } from "../../shared/api/types";
import { generationDraft } from "../images/api";

export function normalizeProject(value: ProjectResponse): Project {
  return {
    ...value,
    cover_id: value.cover_id ?? null,
    draft: generationDraft(value.draft),
    archived: value.archived ?? false,
    favorite_ids: value.favorite_ids ?? [],
    template_id: value.template_id ?? "text-to-image",
    brief: value.brief ?? "",
  };
}
export const projectsApi = {
  create: async (details: {
    name: string;
    parent_folder: string | null;
    template_id?: ProjectResponse["template_id"];
    brief?: string;
  }) => normalizeProject(await api<ProjectResponse>("/projects", details)),
  list: async () =>
    (await api<ProjectResponse[]>("/projects")).map(normalizeProject),
  update: async (
    id: string,
    changes: { name?: string; archived?: boolean; brief?: string },
  ) =>
    normalizeProject(
      await api<ProjectResponse>(`/projects/${id}`, changes, "PATCH"),
    ),
};
