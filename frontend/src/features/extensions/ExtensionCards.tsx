import {
  Ellipsis,
  Info,
  MessageSquare,
  Pencil,
  Plug,
  Sparkles,
  Trash2,
} from "lucide-react";
import { t } from "../../shared/i18n";
import { Menu } from "../../shared/ui/Menu";
import type { Connection, ExtensionKind, Model, Skill } from "./types";
import {
  extensionDescription,
  extensionName,
  extensionReadiness,
} from "./types";

/** Skills or connections, one row each: what it is, on or off, and everything else in a menu. */
export function ExtensionCards({
  items,
  kind,
  models,
  busy,
  onToggle,
  onDetails,
  onEdit,
  onDelete,
  onTry,
}: {
  items: (Skill | Connection)[];
  kind: ExtensionKind;
  models: Model[];
  busy: boolean;
  onToggle: (item: Skill | Connection) => void;
  onDetails: (item: Skill | Connection) => void;
  onEdit: (item: Skill | Connection) => void;
  onDelete: (item: Skill | Connection) => void;
  onTry?: (item: Skill) => void;
}) {
  return (
    <ul className="row-list">
      {items.map((item) => {
        const name = extensionName(item);
        const state = extensionReadiness(item, kind, models);
        return (
          <li key={item.id}>
            <button className="row-open" onClick={() => onEdit(item)}>
              <span data-tone={kind === "skills" ? "orange" : "teal"}>
                {kind === "skills" ? <Sparkles /> : <Plug />}
              </span>
              <span>
                <strong>{name}</strong>
                <small>
                  {item.enabled && !state.ready
                    ? state.detail
                    : extensionDescription(item) || state.detail}
                </small>
              </span>
            </button>
            <input
              type="checkbox"
              role="switch"
              className="switch"
              aria-label={t("Use {name}", { name })}
              checked={item.enabled}
              disabled={busy}
              onChange={() => onToggle(item)}
            />
            <Menu
              className="icon-button"
              label={t("Options for {name}", { name })}
              items={[
                state.ready &&
                  onTry && {
                    label: t("Try it in a chat"),
                    icon: <MessageSquare />,
                    onSelect: () => onTry(item as Skill),
                  },
                {
                  label: t("Change"),
                  icon: <Pencil />,
                  onSelect: () => onEdit(item),
                },
                {
                  label: t("Details"),
                  icon: <Info />,
                  onSelect: () => onDetails(item),
                },
                {
                  label: t("Delete"),
                  icon: <Trash2 />,
                  danger: true,
                  onSelect: () => onDelete(item),
                },
              ]}
            >
              <Ellipsis size={18} />
            </Menu>
          </li>
        );
      })}
    </ul>
  );
}
