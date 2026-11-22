import { statusLabel } from "../../shared/lib/status";
import { getLocale, t } from "../../shared/i18n";

import { Select } from "../../shared/ui/Select";
import { ConnectionEditor } from "./components/ConnectionEditor";
import { ExternalApproval } from "./components/ExternalApproval";
import { ImportExtension } from "./components/ImportExtension";
import { SkillEditor } from "./components/SkillEditor";
import { TrySkill } from "./components/TrySkill";
import { useState } from "react";
import type { Skill } from "./types";

import {
  BookOpen,
  FolderDown,
  LoaderCircle,
  Plug,
  Plus,
  SlidersHorizontal,
} from "lucide-react";
import { api } from "../../shared/api/client";

import "../insights/insights.css";
import "./extensions.css";

import { ExtensionCards } from "./ExtensionCards";
import { DeleteExtension, ExtensionDetails } from "./ExtensionDetails";
import { emptyConnection, emptySkill } from "./types";
import { useExtensionsController } from "./useExtensionsController";
import { ChatToolsPanel } from "./chat-tools/ChatToolsPanel";

export function ExtensionsPage({
  onChat,
}: {
  onChat: (chatId: string, modelId: string) => void;
}) {
  const [trying, setTrying] = useState<Skill | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const {
    catalog,
    tab,
    setTab,
    query,
    setQuery,
    model,
    setModel,
    group,
    setGroup,
    status,
    setStatus,
    sort,
    setSort,
    setDetails,
    deletion,
    setDeletion,
    skill,
    setSkill,
    connection,
    setConnection,
    source,
    setSource,
    importKind,
    setImportKind,
    importing,
    setImporting,
    busy,
    error,
    setError,
    notice,
    setNotice,
    approval,
    setApproval,
    confirmation,
    setConfirmation,
    run,
    groups,
    current,
    visible,
    selected,
    clearFilters,
    enable,
    remove,
    edit,
    exportDocument,
    pending,
  } = useExtensionsController();
  const editingExtensions = tab === "skills" || tab === "mcp";
  return (
    <main className="page extensions-page">
      <div className="page-heading">
        <div>
          <h1>{t("Extensions")}</h1>
          <p className="muted">
            {t("Skills, built-in tools and connections for your models.")}
          </p>
        </div>
        {editingExtensions && (
          <button
            className="button secondary"
            onClick={() => {
              setError("");
              setImporting(true);
            }}
          >
            <FolderDown size={16} />
            {t("Import from file or GitHub")}
          </button>
        )}
      </div>
      {error && !skill && !connection && !importing && !approval && (
        <p className="error-inline" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="insight-notice" role="status">
          {notice}
        </p>
      )}
      {editingExtensions && (
        <div className="extension-intro">
          <BookOpen size={23} />
          <p>
            <strong>
              {tab === "mcp"
                ? t("Connect the tools your assistant needs.")
                : t("Give your models useful instructions.")}
            </strong>
            <span>
              {tab === "mcp"
                ? t(
                    "Add a server, discover its tools, then choose the models that can use them in Assistant mode.",
                  )
                : t(
                    "A skill is a saved set of instructions. Assign a model, switch it on, then try it in Chat.",
                  )}
            </span>
          </p>
        </div>
      )}
      {!catalog && !error && (
        <span role="status" aria-label={t("Loading extensions")}>
          <LoaderCircle className="spin" size={20} />
        </span>
      )}
      <div
        className="insight-tabs"
        role="tablist"
        aria-label={t("Extension sections")}
      >
        {[
          ["skills", t("Skills")],
          ["mcp", t("MCP connections")],
          ["tools", t("Chat Tools")],
          [
            "activity",
            pending.length
              ? t("Activity · pending: {count}", { count: pending.length })
              : t("Activity"),
          ],
        ].map(([id, label]) => (
          <button
            key={id}
            role="tab"
            id={`extension-tab-${id}`}
            aria-controls="extension-panel"
            tabIndex={tab === id ? 0 : -1}
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            onKeyDown={(event) => {
              const tabs = Array.from(
                event.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>(
                  '[role="tab"]',
                ),
              );
              const direction = document.documentElement.dir === "rtl" ? -1 : 1;
              const step =
                event.key === "ArrowRight"
                  ? direction
                  : event.key === "ArrowLeft"
                    ? -direction
                    : 0;
              const index =
                event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? tabs.length - 1
                    : step
                      ? (tabs.indexOf(event.currentTarget) +
                          step +
                          tabs.length) %
                        tabs.length
                      : -1;
              if (index >= 0) {
                event.preventDefault();
                tabs[index].click();
                tabs[index].focus();
              }
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id="extension-panel"
        tabIndex={0}
        aria-labelledby={`extension-tab-${tab}`}
      >
        {tab === "tools" && <ChatToolsPanel />}
        {editingExtensions && (
          <div className="extension-toolbar">
            <input
              aria-label={t("Search extensions")}
              placeholder={t("Find a skill or connection…")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <Select
              aria-label={t("Filter extensions by model")}
              value={model}
              onValueChange={(nextValue) => setModel(nextValue)}
            >
              <option value="all">{t("All models")}</option>
              {catalog?.models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </Select>
            <button
              className="button secondary"
              aria-expanded={filtersOpen}
              aria-controls="extension-filters"
              onClick={() => setFiltersOpen(!filtersOpen)}
            >
              <SlidersHorizontal size={16} />
              {t("Filters")}
              {(group !== "all" || status !== "all") && t(" · Active")}
            </button>
            <button
              className="button primary"
              onClick={() => {
                setError("");
                if (tab === "skills") setSkill({ ...emptySkill });
                else setConnection({ ...emptyConnection });
              }}
            >
              <Plus size={16} />
              {tab === "skills" ? t("New skill") : t("Add MCP server")}
            </button>
          </div>
        )}
        {editingExtensions && (
          <>
            <div
              className="extension-filter-options"
              id="extension-filters"
              hidden={!filtersOpen}
            >
              <label>
                {t("Collection")}
                <Select
                  aria-label={t("Filter extensions by collection")}
                  value={group}
                  onValueChange={(nextValue) => setGroup(nextValue)}
                >
                  <option value="all">{t("All collections")}</option>
                  {groups.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </Select>
              </label>
              <label>
                {t("Status")}
                <Select
                  aria-label={t("Filter extensions by status")}
                  value={status}
                  onValueChange={(nextValue) => setStatus(nextValue)}
                >
                  <option value="all">{t("All statuses")}</option>
                  <option value="enabled">{t("Enabled")}</option>
                  <option value="disabled">{t("Disabled")}</option>
                </Select>
              </label>
              <label>
                {t("Sort")}
                <Select
                  aria-label={t("Sort extensions")}
                  value={sort}
                  onValueChange={(nextValue) => setSort(nextValue)}
                >
                  <option value="name">{t("Name A–Z")}</option>
                  <option value="enabled">{t("Enabled first")}</option>
                  <option value="updated">{t("Recently updated")}</option>
                </Select>
              </label>
              <button className="text-button" onClick={clearFilters}>
                {t("Clear filters")}
              </button>
            </div>
            <p className="extension-count" role="status">
              {t("Showing {shown} of {total} · Enabled: {enabled}", {
                shown: visible.length,
                total: current.length,
                enabled: current.filter((item) => item.enabled).length,
              })}
            </p>
            {!visible.length && (tab === "skills" || !!current.length) && (
              <div className="extension-empty">
                <h2>
                  {current.length
                    ? t("No extensions match")
                    : t("Your skills will live here")}
                </h2>
                <p>
                  {current.length
                    ? t("Try another collection, status, model or search.")
                    : t("Create a skill or import a readable Markdown file.")}
                </p>
                {!!current.length && (
                  <button className="button secondary" onClick={clearFilters}>
                    {t("Show all extensions")}
                  </button>
                )}
              </div>
            )}
          </>
        )}
        {tab === "skills" && (
          <>
            <ExtensionCards
              items={visible}
              kind="skills"
              models={catalog?.models || []}
              busy={busy}
              onToggle={(item) => enable("skills", item)}
              onDetails={(item) => {
                setError("");
                setDetails({ kind: "skills", item });
              }}
              onEdit={(item) => edit("skills", item)}
              onDelete={(item) => remove("skills", item)}
              onTry={setTrying}
            />
            <p className="insight-footnote">
              {t(
                "Text skills shape replies and assistant planning. Image-model skills are guidance for the assistant when it discovers models; they do not alter model weights. Imported skills contain instructions only, and start disabled.",
              )}
            </p>
          </>
        )}
        {tab === "mcp" && (
          <>
            <ExtensionCards
              items={visible}
              kind="connections"
              models={catalog?.models || []}
              busy={busy}
              onToggle={(item) => enable("connections", item)}
              onDetails={(item) => {
                setError("");
                setDetails({ kind: "connections", item });
              }}
              onEdit={(item) => edit("connections", item)}
              onDelete={(item) => remove("connections", item)}
            />
            {!catalog?.connections.length && (
              <div className="extension-empty">
                <Plug size={35} />
                <h2>{t("Bring useful tools to your model")}</h2>
                <p>
                  {t(
                    "Add a local or HTTPS MCP endpoint, or configure an already installed local server. Discover its tools and choose exactly which ones each model can use.",
                  )}
                </p>
                <button
                  className="button primary"
                  onClick={() => setConnection({ ...emptyConnection })}
                >
                  {t("Add your first server")}
                </button>
              </div>
            )}
            <p className="insight-footnote">
              {t(
                "The built-in Servus MCP server is managed in Chat → MCP & tools. These are outgoing connections to other servers. Importing a configuration never installs packages or launches a command.",
              )}
            </p>
          </>
        )}
        {tab === "activity" && (
          <>
            <section className="insight-panel">
              <h2>{t("Pending actions")}</h2>
              {pending.length ? (
                pending.map((a) => (
                  <div className="pending-extension" key={a.id}>
                    <div>
                      <strong>
                        {a.server} · {a.tool}
                      </strong>
                      <small>
                        {t("Waiting for you · expires")}{" "}
                        {new Date(a.expires_at).toLocaleTimeString(getLocale())}
                      </small>
                    </div>
                    <button
                      className="button primary"
                      onClick={() => {
                        setApproval(a);
                        setConfirmation("");
                        setError("");
                      }}
                    >
                      {t("Review action")}
                    </button>
                  </div>
                ))
              ) : (
                <p className="muted">
                  {t("No external tools are waiting for confirmation.")}
                </p>
              )}
            </section>
            <section className="insight-panel extension-history">
              <h2>{t("Recent external tool calls")}</h2>
              {catalog?.events.length ? (
                catalog.events.map((e) => (
                  <details key={e.id}>
                    <summary>
                      {e.tool}{" "}
                      <span>
                        {statusLabel(e.status)} ·{" "}
                        {new Date(e.created_at).toLocaleString(getLocale())}
                      </span>
                    </summary>
                    <pre>{JSON.stringify(e.arguments, null, 2)}</pre>
                  </details>
                ))
              ) : (
                <p className="muted">
                  {t("Calls from your local assistant will appear here.")}
                </p>
              )}
            </section>
            <p className="insight-footnote">
              {t(
                "Deletion-like tool names always require confirmation. You can mark other tools for confirmation in their connection settings. Third-party tools run with the access their server has; only allow tools from servers you trust.",
              )}
            </p>
          </>
        )}
      </div>
      <SkillEditor
        catalog={catalog}
        skill={skill}
        setSkill={setSkill}
        busy={busy}
        error={error}
        setNotice={setNotice}
        run={run}
        groups={groups}
      />
      {trying && (
        <TrySkill
          skill={
            catalog?.skills.find((item) => item.id === trying.id) || trying
          }
          models={catalog?.models || []}
          onClose={() => setTrying(null)}
          onConfigure={() => {
            edit("skills", trying);
            setTrying(null);
          }}
          onChat={onChat}
        />
      )}
      <ConnectionEditor
        catalog={catalog}
        connection={connection}
        setConnection={setConnection}
        busy={busy}
        error={error}
        setNotice={setNotice}
        run={run}
        groups={groups}
      />
      <ImportExtension
        setTab={setTab}
        setSkill={setSkill}
        setConnection={setConnection}
        source={source}
        setSource={setSource}
        importKind={importKind}
        setImportKind={setImportKind}
        importing={importing}
        setImporting={setImporting}
        busy={busy}
        error={error}
        setNotice={setNotice}
        run={run}
      />
      <ExternalApproval
        busy={busy}
        error={error}
        setNotice={setNotice}
        approval={approval}
        setApproval={setApproval}
        confirmation={confirmation}
        setConfirmation={setConfirmation}
        run={run}
      />
      {selected && (
        <ExtensionDetails
          selected={selected}
          models={catalog?.models || []}
          busy={busy}
          error={error}
          onClose={() => !busy && setDetails(null)}
          onToggle={() => enable(selected.kind, selected.item)}
          onEdit={() => edit(selected.kind, selected.item)}
          onDelete={() => remove(selected.kind, selected.item)}
          onExport={() => exportDocument(selected.kind, selected.item)}
        />
      )}
      {deletion && (
        <DeleteExtension
          preview={deletion}
          busy={busy}
          error={error}
          onClose={() => !busy && setDeletion(null)}
          onDelete={(name) =>
            void run(async () => {
              await api(
                "/extensions/" + deletion.kind + "/" + deletion.id,
                { confirmation: name },
                "DELETE",
              );
              setNotice(
                t("{value0} permanently deleted.", { value0: deletion.name }),
              );
              setDeletion(null);
            })
          }
        />
      )}
    </main>
  );
}
