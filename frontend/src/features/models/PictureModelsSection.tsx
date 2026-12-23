import {
  Box,
  Ellipsis,
  ExternalLink,
  Palette,
  RotateCw,
  Tags,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { api, errorMessage } from "../../shared/api/client";
import type { Model } from "../../shared/api/types";
import { familyLabel } from "../../shared/api/types";
import { t } from "../../shared/i18n";
import { useAdvancedFeatures } from "../../shared/lib/advancedFeatures";
import { formatBytes } from "../../shared/lib/format";
import { Menu } from "../../shared/ui/Menu";
import { Select } from "../../shared/ui/Select";
import { SearchField } from "../../shared/ui/SearchField";
import { ModelLabels } from "./components/ModelLabels";
import { OrganizeModel } from "./components/OrganizeModel";
import { PictureModelGallery } from "./PictureModelGallery";
import { RemoveModel } from "./RemoveModel";

/** The Models page tab for picture models: what is installed, and tested ones to add. */
export function PictureModelsSection({
  models,
  onAdd,
  onUpdated,
}: {
  models: Model[];
  onAdd: () => void;
  onUpdated: () => void;
}) {
  const advanced = useAdvancedFeatures();
  const [query, setQuery] = useState("");
  const [groupId, setGroupId] = useState("");
  const [editing, setEditing] = useState<Model | null>(null);
  const [removing, setRemoving] = useState<Model | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const words = query.trim().toLowerCase();
  // Labels and automations sort picture models into groups; this is where they show.
  const groups = advanced
    ? [
        ...new Map(
          models
            .flatMap((model) => model.auto_groups || [])
            .map((item) => [item.id, item]),
        ).values(),
      ]
    : [];
  const group = groups.find((item) => item.id === groupId);
  const shown = models.filter(
    (model) =>
      (!group || model.auto_groups?.some((item) => item.id === group.id)) &&
      [
        model.name,
        model.repo,
        model.license,
        ...(model.labels || []).map((label) => label.name),
        ...(model.collections || []),
      ]
        .join(" ")
        .toLowerCase()
        .includes(words),
  );
  return (
    <>
      {!!models.length && (
        <section
          className="chat-models-section"
          aria-label={t("Picture models on this computer")}
        >
          <div className="section-heading">
            <h2>{t("On this computer")}</h2>
            {models.length > 1 && groups.length > 1 && (
              <Select
                aria-label={t("Show a collection")}
                value={group?.id || ""}
                onValueChange={setGroupId}
              >
                <option value="">{t("All models")}</option>
                {groups.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.dimension === "custom" ? item.name : t(item.name)}
                  </option>
                ))}
              </Select>
            )}
            {(models.length > 5 || query) && (
              <SearchField
                label={t("Search models")}
                placeholder={t("Find a model…")}
                value={query}
                onChange={setQuery}
              />
            )}
          </div>
          <div className="model-list">
            {shown.map((model) => (
              <div className="model-row" key={model.id}>
                <span className="model-icon" aria-hidden="true">
                  {model.kind === "lora" ? (
                    <Palette size={20} />
                  ) : (
                    <Box size={20} />
                  )}
                </span>
                <div className="model-row-title">
                  <h3>{model.name}</h3>
                  <p>
                    {model.kind === "lora"
                      ? t("Style add-on for {name}", {
                          name: familyLabel(model.family),
                        })
                      : familyLabel(model.family)}
                    {advanced && model.license && `, ${model.license}`}
                  </p>
                  {advanced && <ModelLabels labels={model.labels} />}
                </div>
                <Menu
                  className="icon-button"
                  label={t("Options for {value0}", { value0: model.name })}
                  items={[
                    !!model.repo && {
                      label: t("About this model"),
                      icon: <ExternalLink />,
                      onSelect: () =>
                        window.open(
                          `https://huggingface.co/${model.repo}`,
                          "_blank",
                          "noreferrer",
                        ),
                    },
                    advanced && {
                      label: t("Labels and collections"),
                      icon: <Tags />,
                      onSelect: () => setEditing(model),
                    },
                    advanced && {
                      label: t("Read labels again"),
                      icon: <RotateCw />,
                      onSelect: () =>
                        void api(`/models/${model.id}/labels`, {})
                          .then(onUpdated)
                          .catch((e) => setError(errorMessage(e))),
                    },
                    {
                      label: t("Remove"),
                      icon: <Trash2 />,
                      danger: true,
                      onSelect: () => setRemoving(model),
                    },
                  ]}
                >
                  <Ellipsis size={19} />
                </Menu>
              </div>
            ))}
            {!shown.length && (
              <p className="model-list-empty">{t("No model has that name.")}</p>
            )}
          </div>
        </section>
      )}
      {notice && (
        <p className="chat-models-removed" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="error-inline" role="alert">
          {error}
        </p>
      )}
      <section
        className="chat-models-section"
        aria-label={t("Recommended picture models")}
      >
        <div className="section-heading">
          <h2>{t("Get a picture model")}</h2>
          <button className="text-button" onClick={onAdd}>
            {t("Use my own model")}
          </button>
        </div>
        <PictureModelGallery
          hideInstalled
          onInstalled={onUpdated}
          refresh={models.length}
        />
      </section>
      {editing && (
        <OrganizeModel
          model={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            onUpdated();
          }}
        />
      )}
      {removing && (
        <RemoveModel
          name={removing.name}
          path={`/models/${removing.id}`}
          onClose={() => setRemoving(null)}
          onRemoved={(result) => {
            setRemoving(null);
            setNotice(
              result.deletes_files
                ? t(
                    "{value0} was removed. {value1} of disk space is free again.",
                    {
                      value0: result.name,
                      value1: formatBytes(result.freed_bytes),
                    },
                  )
                : t(
                    "{value0} was removed from Servus. Your file was not deleted.",
                    { value0: result.name },
                  ),
            );
            onUpdated();
          }}
        />
      )}
    </>
  );
}
