"""Public search adapters with bounded parsing and a coarse unrelated-result check."""

import re
import time
from urllib.parse import urlencode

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
    terms = keywords(query)
    if not terms:
        return bool(rows)
    # A coarse guard against a provider returning a completely different query.
    # This is not a quality score, fact check, or guarantee of relevance.
    return any(
        sum(
            term in (row.get("title", "") + " " + row.get("body", "") + " " + row.get("href", "")).casefold()
            for term in terms
        )
        >= max(1, (len(terms) * 2 + 2) // 3)
        for row in rows
    )


def rss(client, query):
    from lxml import etree

    with client.response("https://www.bing.com/search?" + urlencode({"q": query, "format": "rss"})) as (
        _,
        response,
    ):
        data = bytearray()
        started = time.monotonic()
        for chunk in response.iter_bytes(65536):
            data.extend(chunk)
            if len(data) > 1024**2 or time.monotonic() - started > 20:
                raise UserError("Search response exceeded its size or time limit.")
    root = etree.fromstring(bytes(data), parser=etree.XMLParser(resolve_entities=False, no_network=True))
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
