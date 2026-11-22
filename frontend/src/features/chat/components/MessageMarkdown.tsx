import { t } from "../../../shared/i18n";
import { Download } from "lucide-react";
import { useRef, type ComponentProps } from "react";
import ReactMarkdown, { type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import { downloadText } from "../../../shared/lib/download";
import { CopyButton } from "../../../shared/ui/CopyButton";

const extensions: Record<string, string> = {
  python: "py",
  javascript: "js",
  typescript: "ts",
  bash: "sh",
  shell: "sh",
  powershell: "ps1",
  json: "json",
  html: "html",
  css: "css",
  yaml: "yaml",
  sql: "sql",
  markdown: "md",
  rust: "rs",
  java: "java",
  go: "go",
  cpp: "cpp",
  c: "c",
};
function CodeBlock({ children, node }: ComponentProps<"pre"> & ExtraProps) {
  const ref = useRef<HTMLPreElement>(null);
  const code = node?.children.find(
    (child) => child.type === "element" && child.tagName === "code",
  );
  const classes = code?.type === "element" ? code.properties.className : [];
  const language = Array.isArray(classes)
    ? String(
        classes.find((name) => String(name).startsWith("language-")) || "",
      ).replace(/^language-/, "")
    : "";
  const text = () => ref.current?.textContent || "";
  return (
    <div className="message-code-block">
      <div className="code-toolbar">
        <span>{language || t("Plain text")}</span>
        <div>
          <CopyButton value={text} label={t("Copy code")} />
          <button
            type="button"
            className="icon-button"
            aria-label={t("Download code")}
            title={t("Download code")}
            onClick={() =>
              downloadText(text(), `snippet.${extensions[language] || "txt"}`)
            }
          >
            <Download size={15} />
          </button>
        </div>
      </div>
      <pre
        ref={ref}
        tabIndex={0}
        aria-label={
          language ? t("{value0} code", { value0: language }) : t("Code block")
        }
      >
        {children}
      </pre>
    </div>
  );
}
export function MessageMarkdown({ content }: { content: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        pre: CodeBlock,
        a: ({ children, href }) => (
          <a href={href} target="_blank" rel="noreferrer">
            {children}
          </a>
        ),
        img: ({ alt }) => (
          <span className="field-hint">
            {t("[Image: ")}
            {alt || t("image reference")}]
          </span>
        ),
      }}
    >
      {content}
    </ReactMarkdown>
  );
}
