"""Web capabilities shared by Chat and explicitly granted workflow agents."""

from servus.modules.assistant.schemas import Empty
from servus.modules.web_access.schemas import URL, BrowserAction, Download, ImageID, Search

WEB_TOOL_NAMES = {
    "web_search",
    "web_read",
    "download_file",
    "browser_open",
    "browser_read",
    "browser_action",
    "browser_screenshot",
    "browser_close",
    "read_screenshot",
}

WEB_GUIDANCE = """WEB
- web_search finds pages by a few keywords; web_read reads one page. After a useful search, read the best result before answering, and give the real URLs you used.
- A URL the user gave is used exactly as written with web_read, browser_open or download_file; do not search for it.
- download_file is only for files at a web address (http or https). Downloads are never opened or run.
- Interactive sites: browser_open, then browser_read and browser_action with the newest snapshot_id; browser_close when done.
- Do not log in, buy, post or change accounts unless the user asked for exactly that. Say plainly when a site blocks you.
"""


def register_web_tools(tools, web):
    definitions = (
        (
            "web_search",
            "Find websites by topic keywords. Not for a URL already supplied by the user: use web_read for that. Returns titles/URLs/snippets; does not read the actual source page.",
            Search,
            lambda r, a: web.client.search(r.query, r.limit),
            False,
        ),
        (
            "web_read",
            "Fetch readable text from a public webpage. Returns source URL; use browser_open for dynamic sites.",
            URL,
            lambda r, a: web.client.read(r.url),
            False,
        ),
        (
            "download_file",
            "Download a public HTTP(S) file from a web address into the selected or named project's downloads folder. Returns a job; wait for completion. Never executes or overwrites files. Not for files already on this computer: use the folder_ tools for those.",
            Download,
            web.download,
            True,
        ),
        (
            "browser_open",
            "Open a public website in this chat/agent's private browser. Returns visible text and current element IDs.",
            URL,
            lambda r, a: web.browse(a, "open", url=r.url),
            False,
        ),
        (
            "browser_read",
            "Read the current browser page and refresh element IDs before interacting.",
            Empty,
            lambda r, a: web.browse(a, "read"),
            False,
        ),
        (
            "browser_action",
            "Click/type/select/press on an observed element ID, scroll or go back. Supply the latest snapshot_id. Each action returns fresh page text and IDs. type fills an input; press Enter submits when requested. No arbitrary code or selectors.",
            BrowserAction,
            lambda r, a: web.browse(a, r.action, **r.model_dump(exclude={"request_id", "action"})),
            True,
        ),
        (
            "browser_screenshot",
            "Capture the browser viewport and extract its text locally. Screenshot text is OCR, not full visual understanding.",
            Empty,
            lambda r, a: web.screenshot(a),
            False,
        ),
        (
            "browser_close",
            "Close this private browser session and discard its cookies.",
            Empty,
            lambda r, a: web.browse(a, "close"),
            False,
        ),
        (
            "read_screenshot",
            "Read OCR text from a screenshot attached to this conversation using its attachment ID.",
            ImageID,
            lambda r, a: web.read_image(a, r.attachment_id),
            False,
        ),
    )
    for name, description, schema, handler, mutation in definitions:
        tools.add(
            name,
            description,
            schema,
            handler,
            mutates=mutation,
            network=name not in {"read_screenshot", "browser_close"},
        )
