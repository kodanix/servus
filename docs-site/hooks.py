"""Adapts the GitHub-flavoured guides in docs/ for the documentation website.

The same Markdown files must read well on GitHub and on the site, so nothing site-specific is
written into them. At build time this hook:

- points links that leave docs/ (README, CONTRIBUTING, source files) at GitHub;
- turns GitHub alerts (`> [!NOTE]`) into admonitions;
- lets Markdown inside `<details>` blocks render;
- gives every page a search-engine description taken from its first paragraph;
- uses the app's mascot as the site logo.
"""

import re
from pathlib import Path

from mkdocs.structure.files import File

REPO = "https://github.com/kodanix/servus"
OUTSIDE = re.compile(r"\]\((?:\.\./)+([^)#\s]*)(#[^)\s]*)?\)")
ALERT = re.compile(r"^> \[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*\n((?:>.*\n?)*)", re.MULTILINE)
KINDS = {"NOTE": "note", "TIP": "tip", "IMPORTANT": "info", "WARNING": "warning", "CAUTION": "danger"}
BREADCRUMB = re.compile(r"^\[All guides\]\(README\.md\)[^\n]*\n", re.MULTILINE)
HOME_LINKS = re.compile(r"^\[Home\]\([^\n]*\n(?:\[[^\n]*\n)?", re.MULTILINE)


def on_files(files, config):
    """Reuse the app's own mascot as the site logo instead of keeping a second copy."""
    mascot = Path(config.config_file_path).parent / "frontend" / "public" / "mascot.png"
    files.append(File.generated(config, "assets/mascot.png", abs_src_path=str(mascot)))
    return files


def outside(match):
    path, anchor = match.group(1), match.group(2) or ""
    if path in ("", "README.md"):
        return f"]({REPO}#readme)" if not anchor else f"]({REPO}{anchor})"
    kind = "blob" if "." in path.rsplit("/", 1)[-1] else "tree"
    return f"]({REPO}/{kind}/main/{path}{anchor})"


def alert(match):
    body = "\n".join("    " + line[1:].lstrip(" ") for line in match.group(2).splitlines())
    return f"!!! {KINDS[match.group(1)]}\n\n{body}\n"


def describe(markdown):
    for block in re.split(r"\n\s*\n", markdown):
        text = block.strip()
        if not text or text[0] in "#[<|>!-`" or text.startswith("**What"):
            continue
        text = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", text)
        text = re.sub(r"[*_`]", "", " ".join(text.split()))
        if len(text) > 158:
            text = text[:157].rsplit(" ", 1)[0].rstrip(",;:") + "…"
        return text
    return None


def on_page_markdown(markdown, page, config, files):
    # The home page keeps the site-wide description from mkdocs.yml.
    if not page.is_homepage and "description" not in page.meta and (description := describe(markdown)):
        page.meta["description"] = description
    markdown = BREADCRUMB.sub("", markdown, count=1)
    markdown = HOME_LINKS.sub("", markdown, count=1) if page.is_homepage else markdown
    markdown = OUTSIDE.sub(outside, markdown)
    markdown = ALERT.sub(alert, markdown)
    return markdown.replace("<details>", '<details markdown="1">')
