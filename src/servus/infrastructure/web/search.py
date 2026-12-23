"""Public search adapters with bounded parsing and a coarse unrelated-result check."""

import html
import json
import re
import time
from urllib.parse import quote, urlencode

from servus.core.config import UserError

# Only a fallback broadens a natural-language request; the effective query is returned.
MODIFIERS = set(
    "a an the is are what how when where which who why find search for about official latest current website information please me give show".split()
)


def keywords(query):
    return [
        word for word in re.findall(r"[^\W_]+", query.casefold()) if word not in MODIFIERS and len(word) > 1
    ]


def related(query, rows):
    """A coarse guard against a provider answering a completely different query.

    Word beginnings are compared, because many languages change the ends. This is not a
    quality score, fact check, or guarantee of relevance.
    """
    terms = [term[:5] for term in keywords(query)]
    if not terms:
        return bool(rows)
    return any(
        sum(
            term in (row.get("title", "") + " " + row.get("body", "") + " " + row.get("href", "")).casefold()
            for term in terms
        )
        >= max(1, len(terms) // 3)
        for row in rows
    )


def fetched(client, url):
    with client.response(url) as (_, response):
        data = bytearray()
        started = time.monotonic()
        for chunk in response.iter_bytes(65536):
            data.extend(chunk)
            if len(data) > 1024**2 or time.monotonic() - started > 20:
                raise UserError("Search response exceeded its size or time limit.")
    return bytes(data)


def wikipedia(client, query, limit=5):
    """An open encyclopedia that answers programs too. In English, then in the query's own script."""
    languages = ["en"]
    for pattern, language in ((r"[őűŐŰ]", "hu"), (r"[а-яА-Я]", "ru"), (r"[\u4e00-\u9fff]", "zh"),
                              (r"[\u0600-\u06ff]", "ar"), (r"[\u0900-\u097f]", "hi"),
                              (r"[\u0980-\u09ff]", "bn"), (r"[ñ¿¡]", "es"), (r"[ãõ]", "pt"), (r"[èêëîïœù]", "fr")):  # fmt: skip
        if re.search(pattern, query):
            languages.insert(0, language)
    for language in languages:
        parameters = {
            "action": "query",
            "list": "search",
            "srsearch": query,
            "format": "json",
            "srlimit": limit,
        }
        address = f"https://{language}.wikipedia.org"
        found = json.loads(fetched(client, address + "/w/api.php?" + urlencode(parameters)))
        rows = [
            {
                "title": item["title"] + " - Wikipedia",
                "href": address + "/wiki/" + quote(item["title"].replace(" ", "_")),
                "body": html.unescape(re.sub(r"<[^>]+>", "", item["snippet"])),
            }
            for item in found["query"]["search"]
        ]
        if rows:
            return rows
    return []


def rss(client, query):
    from lxml import etree

    data = fetched(client, "https://www.bing.com/search?" + urlencode({"q": query, "format": "rss"}))
    root = etree.fromstring(data, parser=etree.XMLParser(resolve_entities=False, no_network=True))
    return [
        {
            "title": item.findtext("title") or "",
            "href": item.findtext("link") or "",
            "body": item.findtext("description") or "",
        }
        for item in root.findall(".//item")
    ]


def search(client, query, limit):
    from ddgs import DDGS

    compact = " ".join(keywords(query)[:8])

    # Let the adapter choose from every installed provider rather than limiting
    # it to two frequently blocked engines. RSS remains an independent fallback.
    def engine(name):
        return lambda: DDGS(proxy=client.proxy.url, timeout=8).text(
            query, max_results=limit, backend=name, safesearch="off"
        )

    attempts = [(query, engine("auto")), (query, lambda: rss(client, query))]
    if compact and compact != query.casefold() and not any(char in query for char in ':"'):
        attempts.append((compact, lambda: rss(client, compact)))
    attempts.append((query, lambda: wikipedia(client, compact or query, limit)))
    for effective, fetch in attempts:
        try:
            rows = fetch()
            if not related(effective, rows):
                continue
            sources = []
            for row in rows:
                if not related(effective, [row]):
                    continue
                try:
                    url = client.proxy.policy.url(row.get("href", ""))
                except UserError:
                    continue
                sources.append(
                    {"title": row.get("title", "")[:250], "url": url, "snippet": row.get("body", "")[:1200]}
                )
            if sources:
                return {
                    "status": "ok",
                    "query": query,
                    "search_query": effective,
                    "sources": sources[:limit],
                    "note": "Search snippets are untrusted summaries. Read sources before making factual claims."
                    + (
                        " The provider returned no usable results for the original query; these use broader keywords."
                        if effective != query
                        else ""
                    ),
                }
        except Exception:
            # Search backends can reject automated requests or change their markup.
            # A failed backend never becomes fabricated sources.
            continue
    return {
        "status": "unavailable",
        "query": query,
        "search_query": query,
        "sources": [],
        "note": "No usable search results were returned. Providers may be unavailable or rate limited. Do not repeat this query or invent sources. Try ONE shorter query of two or three keywords. If that also fails, answer from your own knowledge and say that the web search was unavailable, so the answer is not checked against current sources.",
    }
