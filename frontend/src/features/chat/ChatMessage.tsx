import { serverText } from "../../shared/i18n/messages";
import { friendlyModelName } from "../../shared/lib/modelNames";
import { t } from "../../shared/i18n";
import { memo, useState } from "react";
import { useCurrentCallback } from "../../shared/hooks/useCurrentCallback";
import { CopyButton } from "../../shared/ui/CopyButton";
import { MessageMarkdown } from "./components/MessageMarkdown";
import { GitBranch, Link2, Pencil, RotateCcw } from "lucide-react";
import type { WorkspaceTarget } from "./AssistantTools";
import { FileIcon } from "../files/FileIcon";
import { ReadAloudButton } from "../speaking/ReadAloudButton";
import { ResultCards } from "./components/ResultCards";
import { ToolSteps } from "./components/ToolSteps";
import type { Job } from "../../shared/api/types";
import type { Message } from "./types";
import { ChatImages } from "./components/ChatImages";
import { SaveTaskButton } from "./components/SaveTaskButton";
import { useAdvancedFeatures } from "../../shared/lib/advancedFeatures";

export function ChatMessage(props: Parameters<typeof MessageContent>[0]) {
  const onBranch = useCurrentCallback(props.onBranch);
  const onRevise = useCurrentCallback(props.onRevise);
  const onUseModel = useCurrentCallback(props.onUseModel);
  return (
    <MemoMessage
      {...props}
      onBranch={props.onBranch ? onBranch : undefined}
      onRevise={props.onRevise ? onRevise : undefined}
      onUseModel={props.onUseModel ? onUseModel : undefined}
    />
  );
}
function MessageContent({
  chatId,
  message,
  animate = false,
  job,
  onNavigate,
  actionsDisabled,
  onBranch,
  onRevise,
  onUseModel,
}: {
  chatId?: string;
  message: Message;
  animate?: boolean;
  /** The work behind an unfinished reply, for its progress. */
  job?: Job;
  onNavigate: (target: WorkspaceTarget) => void;
  actionsDisabled?: boolean;
  onBranch?: () => void;
  onRevise?: () => void;
  onUseModel?: (id: string) => void;
}) {
  const [enter] = useState(animate);
  // Token counts, cache and skill details help power users; they only distract newcomers.
  const advanced = useAdvancedFeatures();
  const pending = ["queued", "running"].includes(message.status);
  const working = message.actions?.some(
    (action) => action.status === "running",
  );
  return (
    <article
      className={`chat-message ${message.role}`}
      data-enter={enter || undefined}
      data-pending={pending || undefined}
      aria-label={
        message.role === "user" ? t("Your message") : t("Model reply")
      }
    >
      {message.role === "assistant" && (
        <div className="chat-message-heading">
          <img src="/mark.png" alt="" />
          <strong>{t("Servus")}</strong>
          {message.model_name && (
            <small>
              {advanced
                ? message.model_name
                : friendlyModelName(message.model_name)}
            </small>
          )}
        </div>
      )}
      {!!message.files?.length && (
        <ul className="message-files" aria-label={t("Attached files")}>
          {message.files.map((file) => (
            <li key={file.id}>
              <FileIcon kind={file.kind} size={18} />
              {file.name}
            </li>
          ))}
        </ul>
      )}
      {!!message.attachments?.length && (
        <ChatImages attachments={message.attachments} />
      )}
      {!!message.actions?.length && (
        <ToolSteps actions={message.actions} pending={pending} job={job} />
      )}
      {message.content ? (
        <div className="chat-message-content">
          <MessageMarkdown content={message.content} />
        </div>
      ) : pending && !working ? (
        <div className="chat-thinking" role="status">
          <span />
          <span />
          <span />
          <p>
            {message.status === "queued" && job?.status !== "running"
              ? t("Another task is running. This one is next…")
              : (job?.message && serverText(job.message)) || t("Thinking…")}
          </p>
        </div>
      ) : null}
      {!!message.actions?.length && (
        <ResultCards
          actions={message.actions}
          onNavigate={onNavigate}
          onUseModel={onUseModel}
        />
      )}
      {message.error && (
        <p
          className={`chat-reply-note ${["failed", "outcome_unknown"].includes(message.status) ? "failed" : ""}`}
        >
          {serverText(message.error)}
        </p>
      )}
      {message.finish_reason === "length" && (
        <p className="chat-reply-note">
          {t(
            "Reply length reached. Ask the model to continue, or increase response length in settings.",
          )}
        </p>
      )}
      {message.finish_reason === "step_limit" && (
        <p className="chat-reply-note">
          {t(
            "This reply reached its limit of {count} steps. Completed results are saved. You can raise the limit in the chat settings under Tools.",
            { count: message.step_limit ?? 32 },
          )}
        </p>
      )}
      {!!message.context_sources?.length && (
        <div className="message-context">
          <Link2 size={12} />
          <span>
            {t("Used")}{" "}
            {message.context_sources
              .map((s) =>
                s.turns == null
                  ? s.title
                  : t("{title} (turns: {count})", {
                      title: s.title,
                      count: s.turns,
                    }),
              )
              .join(" · ")}
          </span>
        </div>
      )}
      {!!message.document_sources?.length && (
        <details className="chat-context-usage message-document-sources">
          <summary>
            {t("Document sources")} · {message.document_sources.length}
          </summary>
          {message.document_sources.map((source) => (
            <div key={source.citation}>
              <a href={source.source_url} download>
                {source.name} · {source.locator}
              </a>
              <p>
                <code>{source.citation}</code> {source.text.slice(0, 350)}
              </p>
              <CopyButton
                value={`${source.citation} ${source.name} · ${source.locator}\n${source.text}`}
                label={t("Copy with citation")}
              />
            </div>
          ))}
        </details>
      )}
      {advanced && message.prompt_cached_tokens != null && (
        <details className="chat-context-usage">
          <summary>{t("Prompt cache")}</summary>
          <p>
            {t("Cached tokens")}: {message.prompt_cached_tokens} ·{" "}
            {t("Processed tokens")}: {message.prompt_processed_tokens ?? "—"}
          </p>
        </details>
      )}
      {!!message.omitted_turns && (
        <p className="chat-reply-note">
          {t("Earlier turns excluded to fit the context window: {count}.", {
            count: message.omitted_turns,
          })}
        </p>
      )}
      {advanced && !!message.skills?.length && (
        <details className="chat-context-usage">
          <summary>
            {message.skills.length === 1
              ? t("1 skill included")
              : t("{value0} skills included", {
                  value0: message.skills.length,
                })}
          </summary>
          <p>
            {t("Instructions supplied for this reply:")}{" "}
            {message.skills.map((skill) => skill.name).join(", ")}.
          </p>
        </details>
      )}
      {advanced && message.assistant_context && (
        <details className="chat-context-usage">
          <summary>
            {t("Context: {used} / {limit} tokens", {
              used: message.assistant_context.input_tokens,
              limit: message.assistant_context.context_window,
            })}
            {(message.assistant_context.omitted_turns > 0 ||
              message.assistant_context.compacted_tool_results > 0) &&
              t(" · Automatically trimmed")}
          </summary>
          <p>
            {t(
              "The last assistant step includes instructions, history and tool results. Reserved for the response: {count} tokens. A token is a small piece of text.",
              { count: message.assistant_context.reserved_output_tokens },
            )}
          </p>
          <p>
            {t(
              "Earlier turns excluded: {turns}. Tool results shortened: {results}. The full conversation and action results are still saved, but the model cannot use details excluded from this step.",
              {
                turns: message.assistant_context.omitted_turns,
                results: message.assistant_context.compacted_tool_results,
              },
            )}
          </p>
        </details>
      )}
      {(!!message.content || (!pending && onBranch)) && (
        <div className="message-tools">
          {!!message.content && (
            <CopyButton value={message.content} label={t("Copy message")} />
          )}
          {!pending && message.role === "assistant" && !!message.content && (
            <ReadAloudButton id={message.id} text={message.content} />
          )}
          {chatId &&
            !pending &&
            message.role === "assistant" &&
            message.status === "completed" && (
              <SaveTaskButton
                chatId={chatId}
                messageId={message.id}
                onOpen={() => onNavigate("tasks")}
              />
            )}
          {!pending && onBranch && (
            <>
              <button
                className="icon-button"
                disabled={actionsDisabled}
                aria-label={
                  message.role === "user"
                    ? t("Edit and send again")
                    : t("Answer again")
                }
                title={
                  message.role === "user"
                    ? t("Edit and send again")
                    : t("Answer again")
                }
                onClick={onRevise}
              >
                {message.role === "user" ? (
                  <Pencil size={15} />
                ) : (
                  <RotateCcw size={15} />
                )}
              </button>
              {advanced && (
                <button
                  className="icon-button"
                  disabled={actionsDisabled}
                  aria-label={t("Branch from here")}
                  title={t("Branch from here")}
                  onClick={onBranch}
                >
                  <GitBranch size={15} />
                </button>
              )}
            </>
          )}
          {advanced && message.output_tokens !== undefined && (
            <span>
              {message.output_tokens}
              {t(" tokens · ")}
              {message.seconds}
              {t("s")}
            </span>
          )}
        </div>
      )}
    </article>
  );
}
const MemoMessage = memo(MessageContent);
