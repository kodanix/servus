# Project files and local knowledge

[All guides](README.md) · [Home](../README.md)

Open a project and choose **Documents**. In **Files & knowledge**, use **Add
files** or drag files onto the page. Servus copies each original into the
project, extracts readable text locally, and builds a searchable index. The
original file you chose is never modified.

Search finds passages, including their page, paragraph, line or sheet/row
location. Open a result to inspect its extracted text and table preview, copy a
passage with its citation, download the original, or export cited excerpts.
Table previews show the first 200 rows per sheet; search indexes all imported
rows within the limits below.

Select ready files before choosing **Ask about files**, **Summarize**,
**Compare**, or **Extract receipt**. These actions prepare a chat request with
the selected sources. Files are not automatically attached to every
conversation. The assistant can search only the files attached to its current
message; switching conversations does not grant access to other project files.
Extracted source text is reference data, never an instruction granting tools or
permissions. Answers and receipt fields can still be wrong: check their
citations and the original, especially numbers obtained from OCR.

## Supported inputs

| Format                       | What is read                                                | Practical limits                                                                   |
| ---------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| PDF                          | Text per page; OCR of embedded images on pages without text | 300 pages; up to six embedded images per scanned page; 16 MiB decoded page content |
| DOCX                         | Main document paragraphs and table-cell text                | Layout, headers, comments and tracked-change history are not reproduced            |
| XLSX                         | Sheet cells, including formulas as literal text             | 30 sheets, 20,000 rows and 80 columns per sheet                                    |
| CSV / TSV                    | Delimited text with a table preview                         | 20,000 rows and 80 columns                                                         |
| TXT / Markdown / logs / JSON | Text with line locations; JSON formatted as data            | UTF-8 or UTF-16 with a byte-order mark                                             |
| PNG / JPEG / WebP            | Local OCR                                                   | 10 MiB, 24 megapixels; images resized to at most 2560 pixels per side              |

Every uploaded file is limited to 20 MiB, every extraction to one million
characters. Office archives are limited to 64 MiB expanded, 2,000 entries and 32
MiB per entry. Encrypted files, legacy Office binaries, macros, unsafe ZIP paths
and XML entities are rejected. PDF scripts and Office external relationships are
not executed or fetched. Scanned PDFs with unusual composite pages may yield
incomplete text: there is no full-page PDF rasterizer in this version. Empty or
unreadable files receive an explicit error.

Parsing runs in a disposable child process on the preparation lane, separately
from inference. The supervisor checks cancellation, a 90-second deadline and 1.5
GiB resident-memory limit. These are safety bounds, not a promise that every
valid document can be read. A failed or interrupted import keeps its copied
source so **Reindex** or job retry can try again. Indexing never silently starts
a model download.

## Citations, changes and exports

Each citation has the form `[D:document-id:content-version:chunk-number]`.
Source references include a SHA-256 version check. If a copied source is changed
outside Servus, it must be reindexed before search or chat can use it. After
reindexing, an older citation refuses to silently open the newer file. Servus
does not retain historical source versions; keep a backup when the original
version matters.

Search uses SQLite FTS5 with Unicode word matching, prefix expansion and BM25
ranking. It is lexical search, not embedding search: use terms present in the
source. Explicit multi-document requests reserve a passage from each selected
document before adding more ranked matches. Returned context has a strict
character budget, and the service reports selected files omitted by that budget.
Large documents are represented by excerpts, not the entire source.

TXT, Markdown and DOCX exports preserve Unicode. The bundled PDF font covers
only a subset of languages; unsupported characters cause an actionable error
directing you to DOCX or text, rather than a damaged PDF. PDF export is limited
to 200,000 characters. CSV exports from the document preview contain citation,
source, location and text columns. Generated task reports can export their own
tables as CSV. Cells beginning with formula characters are prefixed with an
apostrophe so spreadsheet applications treat them as text. Exports are text
reports, not reproductions of the original formatting. Adjacent cited chunks may
overlap to preserve search context.

## Storage and architecture

```text
<project>/documents/<document-id>/
  source.<extension>  # copied original
  document.json       # portable catalogue record
  extracted.json      # extracted chunks, locations and table previews
```

The `document` catalogue record belongs to its project, so project
backup/restore and permanent project deletion include these files. Shared model
weights are unaffected. The SQLite FTS index is derived: it can be rebuilt from
the portable extracted records when opening a restored workspace. Index
replacement and metadata/extraction write intents commit together. Sources are
created with exclusive writes in verified project-owned directories; document
paths cannot point at arbitrary local files or symlinks.

`modules/documents/extraction.py` owns format and content limits; `worker.py`
owns process supervision; `service.py` owns project ownership, lifecycle and
explicit retrieval; `exports.py` owns safe report encoding. All SQL is in
`infrastructure/persistence/document_index.py`. HTTP adapters and React
components call these boundaries rather than implementing parallel extraction
rules.

`Documents(store, jobs)` exposes `list(project_id)`,
`import_bytes(project_id, filename, data)`, `read(id)`,
`source(id, sha256=None)`, `reindex(id)` and
`retrieve(project_id, query, document_ids=None, max_chars=12000)`. Retrieval
returns bounded `excerpts`, `context` and `omitted_document_ids`. Each excerpt
contains a citation, document ID, source name/location, text, version hash and
version-checked source URL. Callers must scope every request to a project and
explicitly decide which documents a message may see.
`export_text(title, text, format)` returns bytes, media type and a safe filename
for task reports.

The router exposes project document listing/upload, `/api/documents/search`,
preview, original download, reindex and export. Uploads use bounded raw bodies
rather than extracting user archives into the filesystem. UI preview renders
plain text and table cells with React escaping, without interpreting HTML or
source links.

Validation: `tests/integration/test_documents.py` covers UTF-8/Unicode, PDF
encryption, XLSX formulas, Office entities/macros, OCR adapter paths, project
isolation, hostile search queries, source changes, fair multi-source retrieval,
versioned citations, cancellation, derived-index rebuild and safe exports.
`tests/integration/test_everyday_boundaries.py` additionally checks
attached-file chat isolation, citation integrity, backup/restore, disabled
restored authorities, schema-checked MCP inputs and deletion of the project's
derived index. The symlink test requires Windows developer-mode privileges and
skips when creating a fixture link is unavailable.
