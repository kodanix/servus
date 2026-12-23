import { t } from "../../../shared/i18n";
import { ModelBindings } from "./ModelBindings";
import { useEffect, useState } from "react";
import type { Workspace } from "../../projects/workspace/types";

import { Select } from "../../../shared/ui/Select";

import { RefreshCw, Save } from "lucide-react";
import { api } from "../../../shared/api/client";
import { SwitchRow } from "../../../shared/ui/SettingRow";
import { Modal } from "../../../shared/ui/Modal";
import type { Connection } from "../types";
import { connectionBody, toggle } from "../types";

import { OrganizationFields } from "../ExtensionDetails";

import type { ExtensionsPageController } from "../useExtensionsController";
type Props = Pick<
  ExtensionsPageController,
  | "catalog"
  | "connection"
  | "setConnection"
  | "busy"
  | "error"
  | "setNotice"
  | "run"
  | "groups"
>;
export function ConnectionEditor({
  catalog,
  connection,
  setConnection,
  busy,
  error,
  setNotice,
  run,
  groups,
}: Props) {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  useEffect(() => {
    if (connection)
      void api<Workspace[]>("/sandboxes")
        .then(setWorkspaces)
        .catch(() => setWorkspaces([]));
  }, [connection?.id]);
  return (
    <>
      {connection && (
        <Modal
          title={connection.id ? t("Change connection") : t("New connection")}
          onClose={() => !busy && setConnection(null)}
          wide
        >
          <form
            className="extension-form"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                const saved = await api<Connection>(
                  "/extensions/connections" +
                    (connection.id ? "/" + connection.id : ""),
                  connectionBody(connection),
                  connection.id ? "PUT" : "POST",
                );
                setConnection(saved);
                setNotice(t("Connection saved."));
              });
            }}
          >
            <div className="extension-fields">
              <label>
                {t("Name")}
                <input
                  required
                  maxLength={80}
                  value={connection.name}
                  onChange={(e) =>
                    setConnection({ ...connection, name: e.target.value })
                  }
                />
              </label>
              <label>
                {t("How to reach it")}
                <Select
                  aria-label={t("How to reach it")}
                  value={connection.transport}
                  onValueChange={(nextValue) =>
                    setConnection({
                      ...connection,
                      transport: nextValue as Connection["transport"],
                      cwd: null,
                      token_env: "",
                      allowed_tools: [],
                      tools: [],
                    })
                  }
                >
                  <option value="http">{t("By address (URL)")}</option>
                  <option value="stdio">
                    {t("Start a program on this computer")}
                  </option>
                  <option value="sandbox">
                    {t("Start a program in a project")}
                  </option>
                </Select>
              </label>
            </div>
            <label>
              {t("Description")}
              <input
                maxLength={500}
                value={connection.description}
                onChange={(e) =>
                  setConnection({ ...connection, description: e.target.value })
                }
              />
            </label>
            {connection.transport === "http" ? (
              <>
                <label>
                  {t("Address")}
                  <input
                    aria-label={t("MCP server URL")}
                    required
                    value={connection.url}
                    onChange={(e) =>
                      setConnection({
                        ...connection,
                        url: e.target.value,
                        allowed_tools: [],
                        tools: [],
                      })
                    }
                  />
                </label>
                <label>
                  {t("Name of the variable with the key (optional)")}
                  <input
                    placeholder={t("MY_MCP_TOKEN")}
                    value={connection.token_env}
                    onChange={(e) =>
                      setConnection({
                        ...connection,
                        token_env: e.target.value,
                      })
                    }
                  />
                </label>
                <p className="field-hint">
                  {t(
                    "Enter the variable name, not a secret. Servus reads its value from the environment it was launched with.",
                  )}
                </p>
              </>
            ) : (
              <>
                {connection.transport === "sandbox" && (
                  <label>
                    {t("Project workspace")}
                    <Select
                      aria-label={t("MCP workspace")}
                      value={connection.workspace_id || ""}
                      onValueChange={(workspace_id) =>
                        setConnection({
                          ...connection,
                          workspace_id,
                          allowed_tools: [],
                          tools: [],
                        })
                      }
                    >
                      <option value="">
                        {t("Choose a prepared workspace")}
                      </option>
                      {workspaces
                        .filter((w) => w.assistant_enabled)
                        .map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name}
                          </option>
                        ))}
                    </Select>
                    <small>
                      {t(
                        "Prepare a workspace in Projects and allow assistant access first. The server runs offline inside it.",
                      )}
                    </small>
                  </label>
                )}
                <label>
                  {t("Program")}
                  <input
                    aria-label={t("MCP executable")}
                    required
                    placeholder={
                      connection.transport === "sandbox"
                        ? t("python3")
                        : t("C:\\path\\to\\python.exe")
                    }
                    value={connection.command}
                    onChange={(e) =>
                      setConnection({
                        ...connection,
                        command: e.target.value,
                        allowed_tools: [],
                        tools: [],
                      })
                    }
                  />
                </label>
                <label>
                  {t("Extra words for the program, one per line")}
                  <textarea
                    aria-label={t("MCP command arguments")}
                    value={connection.args.join("\n")}
                    onChange={(e) =>
                      setConnection({
                        ...connection,
                        args: e.target.value.split("\n"),
                        allowed_tools: [],
                        tools: [],
                      })
                    }
                  />
                </label>
                {connection.transport !== "sandbox" && (
                  <label>
                    {t("Folder to start in (optional)")}
                    <input
                      value={connection.cwd || ""}
                      onChange={(e) =>
                        setConnection({
                          ...connection,
                          cwd: e.target.value || null,
                        })
                      }
                    />
                  </label>
                )}
                <p className="field-hint">
                  {t(
                    "Discovering tools or calling them launches this command. Use an already installed server you trust. Arguments are passed directly, without a shell.",
                  )}
                </p>
              </>
            )}
            <div className="tool-discovery-heading">
              <h3>{t("What Servus may do with it")}</h3>
              <button
                type="button"
                className="button secondary"
                disabled={busy || !connection.id}
                onClick={() =>
                  void run(async () => {
                    const saved = await api<Connection>(
                      "/extensions/connections/" + connection.id,
                      connectionBody(connection),
                      "PUT",
                    );
                    setConnection(
                      await api<Connection>(
                        "/extensions/connections/" + saved.id + "/discover",
                        {},
                      ),
                    );
                  })
                }
              >
                <RefreshCw size={15} />
                {t("Look what it can do")}
              </button>
            </div>
            {!connection.id && (
              <p className="field-hint">
                {t("Save first. Then Servus looks what it can do.")}
              </p>
            )}
            <div className="external-tools">
              {connection.tools?.map((tool) => (
                <details key={tool.name}>
                  <summary>
                    <span>{tool.name}</span>
                    <small>
                      {tool.annotations?.readOnlyHint
                        ? t("Read only")
                        : t("Can make changes")}
                    </small>
                  </summary>
                  <p>{tool.description}</p>
                  <div className="tool-permissions">
                    <label className="check-label">
                      <input
                        type="checkbox"
                        checked={connection.allowed_tools.includes(tool.name)}
                        onChange={() =>
                          setConnection({
                            ...connection,
                            allowed_tools: toggle(
                              connection.allowed_tools,
                              tool.name,
                            ),
                          })
                        }
                      />
                      {t("Allow")}
                    </label>
                    <label className="check-label">
                      <input
                        type="checkbox"
                        checked={connection.confirmation_tools.includes(
                          tool.name,
                        )}
                        onChange={() =>
                          setConnection({
                            ...connection,
                            confirmation_tools: toggle(
                              connection.confirmation_tools,
                              tool.name,
                            ),
                          })
                        }
                      />
                      {t("Ask me every time")}
                    </label>
                  </div>
                  <pre>{JSON.stringify(tool.inputSchema, null, 2)}</pre>
                </details>
              ))}
            </div>
            <SwitchRow
              title={t("Use this connection")}
              checked={connection.enabled}
              onChange={(enabled) => setConnection({ ...connection, enabled })}
            />
            <details className="extension-more">
              <summary>{t("More options")}</summary>
              <div className="extension-form">
                <ModelBindings
                  models={(catalog?.models || []).filter(
                    (m) => m.type === "text_model" || m.type === "provider",
                  )}
                  value={connection.model_ids}
                  onChange={(ids) =>
                    setConnection({ ...connection, model_ids: ids })
                  }
                />
                <OrganizationFields
                  key={connection.id || "new"}
                  item={connection}
                  groups={groups.filter((g) => g !== "Ungrouped")}
                  onChange={(change) =>
                    setConnection({ ...connection, ...change })
                  }
                />
                <details className="readable-config">
                  <summary>{t("Technical details")}</summary>
                  <pre>
                    {JSON.stringify(connectionBody(connection), null, 2)}
                  </pre>
                </details>
              </div>
            </details>
            {error && (
              <p className="error-inline" role="alert">
                {error}
              </p>
            )}
            <div className="modal-actions">
              <button
                className="button secondary"
                type="button"
                disabled={busy}
                onClick={() => setConnection(null)}
              >
                {t("Close")}
              </button>
              <button className="button primary" disabled={busy}>
                <Save size={15} />
                {t("Save")}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
