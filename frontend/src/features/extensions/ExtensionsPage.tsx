import {
  Activity,
  FolderDown,
  LoaderCircle,
  Plug,
  Plus,
  Sparkles,
  Wrench,
} from "lucide-react";
import { useState } from "react";
import { api } from "../../shared/api/client";
import { getLocale, t } from "../../shared/i18n";
import { statusLabel } from "../../shared/lib/status";
import { EmptyState } from "../../shared/ui/EmptyState";
import { PageHeader } from "../../shared/ui/PageHeader";
import { SearchField } from "../../shared/ui/SearchField";
import { Tabs } from "../../shared/ui/Tabs";
import { ChatToolsPanel } from "./chat-tools/ChatToolsPanel";
import { ConnectionEditor } from "./components/ConnectionEditor";
import { ExternalApproval } from "./components/ExternalApproval";
import { ImportExtension } from "./components/ImportExtension";
import { SkillEditor } from "./components/SkillEditor";
import { TrySkill } from "./components/TrySkill";
import { ExtensionCards } from "./ExtensionCards";
import { DeleteExtension, ExtensionDetails } from "./ExtensionDetails";
import "./extensions.css";
import { emptyConnection, emptySkill, isChatModel, type Skill } from "./types";
import { useExtensionsController } from "./useExtensionsController";

/** Below this many rows a search box is only one more thing to look at. */
const SEARCH_FROM = 7;

export function ExtensionsPage({
  onChat,
}: {
  onChat: (chatId: string, modelId: string) => void;
}) {
  const [trying, setTrying] = useState<Skill | null>(null);
  const {
    catalog,
    tab,
    setTab,
    query,
    setQuery,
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
    enable,
    remove,
    edit,
    exportDocument,
    pending,
  } = useExtensionsController();
  const chatModels = (catalog?.models || [])
    .filter(isChatModel)
    .map((model) => model.id);
  const kind = tab === "mcp" ? "connections" : "skills";
  const listed = tab === "skills" || tab === "mcp";
  // New things are switched on for every chat model, so they work right after saving.
  function add() {
    setError("");
    if (kind === "skills")
      setSkill({ ...emptySkill, enabled: true, model_ids: chatModels });
    else
      setConnection({
        ...emptyConnection,
        enabled: true,
        model_ids: chatModels,
      });
  }
  const addButton = (
    <button className="button primary" disabled={!catalog} onClick={add}>
      <Plus size={16} />
      {kind === "skills" ? t("New skill") : t("New connection")}
    </button>
  );
  return (
    <main className="page extensions-page">
      <PageHeader
        title={t("Add-ons")}
        description={t(
          "Teach Servus how you like things done, and connect other programs.",
        )}
      >
        {listed && (
          <div className="heading-actions">
            <button
              className="button secondary"
              onClick={() => {
                setError("");
                setImportKind(kind === "skills" ? "skill" : "mcp");
                setImporting(true);
              }}
            >
              <FolderDown size={16} />
              {t("Get from a link or file")}
            </button>
            {!!current.length && addButton}
          </div>
        )}
      </PageHeader>
      <Tabs
        label={t("Add-ons")}
        idPrefix="extension"
        value={tab}
        onChange={setTab}
        items={[
          { id: "skills", label: t("Skills"), icon: <Sparkles size={16} /> },
          { id: "mcp", label: t("Connections"), icon: <Plug size={16} /> },
          {
            id: "tools",
            label: t("What Servus can do"),
            icon: <Wrench size={16} />,
          },
          {
            id: "activity",
            label: t("Activity"),
            icon: <Activity size={16} />,
            count: pending.length || undefined,
          },
        ]}
      />
      {error && !skill && !connection && !importing && !approval && (
        <p className="error-inline" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="extension-notice" role="status">
          {notice}
        </p>
      )}
      <div
        className="tab-panel"
        role="tabpanel"
        key={tab}
        id={`extension-panel-${tab}`}
        aria-labelledby={`extension-tab-${tab}`}
      >
        {listed && !catalog && !error && (
          <span role="status" aria-label={t("Loading add-ons")}>
            <LoaderCircle className="spin" size={20} />
          </span>
        )}
        {listed && current.length >= SEARCH_FROM && (
          <SearchField
            label={t("Search add-ons")}
            value={query}
            onChange={setQuery}
          />
        )}
        {listed && catalog && (
          <ExtensionCards
            items={visible}
            kind={kind}
            models={catalog.models}
            busy={busy}
            onToggle={(item) => enable(kind, item)}
            onDetails={(item) => {
              setError("");
              setDetails({ kind, item });
            }}
            onEdit={(item) => edit(kind, item)}
            onDelete={(item) => remove(kind, item)}
            onTry={kind === "skills" ? setTrying : undefined}
          />
        )}
        {listed && catalog && !!current.length && !visible.length && (
          <p className="empty-inline">{t("Nothing found.")}</p>
        )}
        {listed && catalog && !current.length && (
          <EmptyState
            icon={kind === "skills" ? <Sparkles /> : <Plug />}
            title={
              kind === "skills"
                ? t("Teach Servus how you like it")
                : t("Connect another program")
            }
            text={
              kind === "skills"
                ? t(
                    "For example: always answer in short sentences, or write emails the way I do.",
                  )
                : t(
                    "Servus can use any program that has an MCP server, such as a calendar or a notes app.",
                  )
            }
          >
            {addButton}
          </EmptyState>
        )}
        {tab === "tools" && <ChatToolsPanel />}
        {tab === "activity" && (
          <>
            <section className="extension-panel">
              <h2>{t("Waiting for your OK")}</h2>
              {pending.length ? (
                pending.map((a) => (
                  <div className="pending-extension" key={a.id}>
                    <div>
                      <strong>
                        {a.server}: {a.tool}
                      </strong>
                      <small>
                        {t("Until {time}", {
                          time: new Date(a.expires_at).toLocaleTimeString(
                            getLocale(),
                          ),
                        })}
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
                      {t("Look at it")}
                    </button>
                  </div>
                ))
              ) : (
                <p className="muted">{t("Nothing is waiting.")}</p>
              )}
            </section>
            <section className="extension-panel extension-history">
              <h2>{t("What connected programs did")}</h2>
              {catalog?.events.length ? (
                catalog.events.map((e) => (
                  <details key={e.id}>
                    <summary>
                      {e.tool}{" "}
                      <span>
                        {statusLabel(e.status)},{" "}
                        {new Date(e.created_at).toLocaleString(getLocale())}
                      </span>
                    </summary>
                    <pre>{JSON.stringify(e.arguments, null, 2)}</pre>
                  </details>
                ))
              ) : (
                <p className="muted">{t("Nothing yet.")}</p>
              )}
            </section>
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
