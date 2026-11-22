// Convert author-written UI literals to explicit translation calls. Never visit user data.
const ts = require("../frontend/node_modules/typescript");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "../frontend/src");
const messages = new Set();
const attrs = new Set([
  "title",
  "aria-label",
  "placeholder",
  "alt",
  "label",
  "description",
  "hint",
  "detail",
  "action",
  "emptyLabel",
  "searchPlaceholder",
]);
const props = new Set([
  "label",
  "description",
  "hint",
  "detail",
  "title",
  "help",
  "placeholder",
  "emptyMessage",
]);
const calls = new Set([
  "setError",
  "setNotice",
  "setSuccess",
  "setMessage",
  "alert",
  "confirm",
  "window.confirm",
]);
const displayVariables = new Set([
  "label",
  "title",
  "modelHint",
  "triggerLabel",
  "emptyLabel",
]);
const editsEnabled = process.argv.includes("--write");
const checkOnly = process.argv.includes("--check");
const findings = [];
const identifiers = new Set([
  "Python",
  "Node.js",
  "Markdown",
  "Word",
  "PDF",
  "SHA-256",
  "imap.example.com",
  "Europe/Budapest",
]);
function readable(s) {
  const text = s.replace(/\{\w+\}/g, "").trim();
  return (
    /[A-Za-z]/.test(text) &&
    !identifiers.has(text) &&
    !/^(https?:|\/|[A-Z]:\\|#[\da-f]+$)/i.test(text) &&
    !/^(?:·\s*)?Ctrl(?:[\s/+⌘-]|Shift|Alt|Space|Enter|[A-Z])+$/.test(text)
  );
}
function entities(s) {
  return s.replace(
    /&(#x[\da-f]+|#\d+|amp|apos|quot|lt|gt|nbsp);/gi,
    (match, key) =>
      key[0] === "#"
        ? String.fromCodePoint(
            key[1] === "x" ? parseInt(key.slice(2), 16) : +key.slice(1),
          )
        : { amp: "&", apos: "'", quot: '"', lt: "<", gt: ">", nbsp: "\u00a0" }[
            key
          ] || match,
  );
}
function files(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory()
        ? files(path.join(dir, e.name))
        : [path.join(dir, e.name)],
    );
}
for (const file of files(root).filter(
  (f) => /\.tsx?$/.test(f) && !/[\\/]generated[\\/.]/.test(f),
)) {
  const source = fs.readFileSync(file, "utf8");
  const ast = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith("tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const edits = [];
  function add(node, value, jsx = false) {
    if (!readable(value)) return;
    messages.add(value);
    const call = `t(${JSON.stringify(value)})`;
    edits.push({
      start: node.getStart(ast),
      end: node.end,
      text: jsx ? `{${call}}` : call,
    });
  }
  function rendered(node) {
    let p = node.parent;
    if (
      ts.isArrayLiteralExpression(p) &&
      p.elements.length === 2 &&
      p.elements[1] === node &&
      ts.isStringLiteral(p.elements[0]) &&
      /^[a-z_-]+$/.test(p.elements[0].text) &&
      ts.isArrayLiteralExpression(p.parent)
    )
      return true;
    if (
      ts.isReturnStatement(p) &&
      /[\\/]automation[\\/]catalog\.ts$/.test(file)
    ) {
      let fn = p.parent;
      while (fn && !ts.isFunctionDeclaration(fn)) fn = fn.parent;
      if (fn?.name?.text === "summary") return true;
    }
    if (
      ts.isPropertyAssignment(p) &&
      ["name", "path"].includes(p.name.getText(ast)) &&
      /[\\/]automation[\\/]catalog\.ts$/.test(file)
    ) {
      let declaration = p.parent;
      while (declaration && !ts.isVariableDeclaration(declaration))
        declaration = declaration.parent;
      if (declaration?.name?.getText(ast) === "templates") return true;
    }
    if (ts.isJsxExpression(p))
      return (
        !ts.isJsxAttribute(p.parent) || attrs.has(p.parent.name.getText(ast))
      );
    if (ts.isConditionalExpression(p) && p.condition !== node)
      return rendered(p);
    if (ts.isParenthesizedExpression(p)) return rendered(p);
    if (
      ts.isBinaryExpression(p) &&
      [
        ts.SyntaxKind.BarBarToken,
        ts.SyntaxKind.QuestionQuestionToken,
        ts.SyntaxKind.AmpersandAmpersandToken,
      ].includes(p.operatorToken.kind) &&
      p.right === node
    )
      return rendered(p);
    if (
      ts.isPropertyAssignment(p) &&
      props.has(p.name.getText(ast).replace(/["']/g, ""))
    )
      return true;
    if (ts.isCallExpression(p) && calls.has(p.expression.getText(ast)))
      return true;
    if (ts.isNewExpression(p) && p.expression.getText(ast) === "Error")
      return true;
    if (
      (ts.isVariableDeclaration(p) || ts.isBindingElement(p)) &&
      p.initializer === node &&
      displayVariables.has(p.name.getText(ast))
    )
      return true;
    return false;
  }
  function visit(node) {
    if (ts.isCallExpression(node) && node.expression.getText(ast) === "t") {
      if (ts.isStringLiteral(node.arguments[0]))
        messages.add(node.arguments[0].text);
      function nested(part) {
        if (ts.isCallExpression(part) && part.expression.getText(ast) === "t")
          visit(part);
        else ts.forEachChild(part, nested);
      }
      for (const argument of node.arguments.slice(1)) nested(argument);
      return;
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.getText(ast) === "matchesSettings" &&
      ts.isArrayLiteralExpression(node.arguments[1])
    ) {
      for (const item of node.arguments[1].elements)
        if (ts.isStringLiteral(item)) messages.add(item.text);
    }
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.PlusToken &&
      rendered(node)
    ) {
      const parts = [];
      function flatten(n) {
        if (
          ts.isBinaryExpression(n) &&
          n.operatorToken.kind === ts.SyntaxKind.PlusToken
        ) {
          flatten(n.left);
          flatten(n.right);
        } else parts.push(n);
      }
      flatten(node);
      if (
        parts.some((part) => ts.isStringLiteral(part) && readable(part.text))
      ) {
        let key = "";
        const values = [];
        for (const part of parts) {
          if (ts.isStringLiteral(part)) key += part.text;
          else {
            const name = `value${values.length}`;
            key += `{${name}}`;
            values.push(`${name}: ${part.getText(ast)}`);
          }
        }
        messages.add(key);
        edits.push({
          start: node.getStart(ast),
          end: node.end,
          text: `t(${JSON.stringify(key)}, {${values.join(", ")}})`,
        });
        return;
      }
    }
    if (ts.isJsxText(node)) {
      // JSX folds line indentation, but retains inline leading/trailing spaces.
      const raw = node.getFullText(ast);
      const lines = raw.replace(/\r/g, "").split("\n");
      const folded = entities(
        lines
          .map((line, i) => {
            line = line.replace(/\t/g, " ");
            if (i > 0) line = line.replace(/^ +/, "");
            if (i < lines.length - 1) line = line.replace(/ +$/, "");
            return line;
          })
          .filter(Boolean)
          .join(" "),
      );
      if (readable(folded)) {
        messages.add(folded);
        edits.push({
          start: node.pos,
          end: node.end,
          text: `{t(${JSON.stringify(folded)})}`,
        });
      }
      return;
    }
    if (ts.isTemplateExpression(node) && rendered(node)) {
      let key = node.head.text;
      const values = [];
      node.templateSpans.forEach((span, i) => {
        key += `{value${i}}` + span.literal.text;
        values.push(`value${i}: ${span.expression.getText(ast)}`);
      });
      if (readable(key)) {
        messages.add(key);
        edits.push({
          start: node.getStart(ast),
          end: node.end,
          text: `t(${JSON.stringify(key)}, {${values.join(", ")}})`,
        });
      }
      return;
    }
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (
        ts.isJsxAttribute(node.parent) &&
        attrs.has(node.parent.name.getText(ast))
      )
        add(node, entities(node.text), true);
      else if (rendered(node)) add(node, node.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  for (const edit of edits)
    findings.push({
      file: path.relative(root, file),
      line: ast.getLineAndCharacterOfPosition(edit.start).line + 1,
      text: edit.text,
    });
  if (editsEnabled && edits.length) {
    let result = source;
    for (const e of edits.sort((a, b) => b.start - a.start))
      result = result.slice(0, e.start) + e.text + result.slice(e.end);
    if (!/import\s*\{[^}]*\bt\b[^}]*\}\s*from/.test(result)) {
      let target = path
        .relative(path.dirname(file), path.join(root, "shared/i18n"))
        .replace(/\\/g, "/");
      if (!target.startsWith(".")) target = "./" + target;
      result = `import { t } from ${JSON.stringify(target)};\n` + result;
    }
    fs.writeFileSync(file, result);
  }
}
fs.mkdirSync(path.join(root, "shared/i18n/locales"), { recursive: true });
const serverFile = path.join(root, "shared/i18n/server-messages.json");
if (fs.existsSync(serverFile))
  for (const source of JSON.parse(fs.readFileSync(serverFile, "utf8")))
    messages.add(source);
for (const source of JSON.parse(
  fs.readFileSync(path.join(root, "shared/i18n/server-templates.json"), "utf8"),
))
  messages.add(source);
// Some reviewed labels arrive as metadata, rather than literals in a component.
const glossary = JSON.parse(
  fs.readFileSync(path.join(__dirname, "ui-terminology.json"), "utf8"),
);
for (const source of Object.keys(glossary.terms)) messages.add(source);
for (const file of files(path.resolve(__dirname, "../desktop/src")).filter(
  (file) => file.endsWith(".cjs"),
)) {
  const ast = ts.createSourceFile(
    file,
    fs.readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );
  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      ["t", "this.t"].includes(node.expression.getText(ast)) &&
      ts.isStringLiteral(node.arguments[0])
    )
      messages.add(node.arguments[0].text);
    ts.forEachChild(node, visit);
  };
  visit(ast);
}
const target = path.join(root, "shared/i18n/locales/en.json");
if (checkOnly) {
  const existing = JSON.parse(fs.readFileSync(target, "utf8"));
  const report = {
    messages: messages.size,
    missing: [...messages].filter((key) => !(key in existing)).sort(),
    untranslated: findings,
    obsolete: Object.keys(existing).filter((key) => !messages.has(key)),
  };
  console.log(JSON.stringify(report, null, 2));
  if (report.missing.length || report.untranslated.length) process.exitCode = 1;
} else {
  fs.writeFileSync(
    target,
    JSON.stringify(
      Object.fromEntries([...messages].sort().map((s) => [s, s])),
      null,
      2,
    ) + "\n",
  );
  console.log(
    `${messages.size} UI messages${editsEnabled ? " instrumented" : ""}.`,
  );
}
