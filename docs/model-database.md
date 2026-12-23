# Model database

[All guides](README.md) · [Home](../README.md)

Open **Models → Find more**. It first shows the models Servus can run: chat,
picture, text to speech and speech to text. **Also show models Servus cannot
run** adds the rest. **Settings → General → Show expert options** adds the
filters, quality results and refresh settings described below. Installed models
are in the **Chat**, **Pictures** and **Voice** tabs. The
database is a local SQLite cache of public Hugging Face metadata; browsing
cached entries works offline. The first visit fetches a small starter catalog.
Automatic refresh, enabled initially, runs when the database is opened and its
last attempt is more than 24 hours old. Open **Refresh settings** to turn it
off, or refresh manually. Refresh never downloads weights.

Search filters the cache immediately. **Search Hugging Face** adds up to 30
public results for the current task/query; entering `owner/repository` fetches
that exact repository. Task filters include chat, images, text to speech, speech
recognition, embeddings, vision, video, translation and summarization. Results
include task labels, declared license, weight formats, parameter count when
reported, popularity, revision, source link, file inventory and known sizes.

Task shortcuts show the number of cached models in each category and keep the
full task selector synchronized. Task icons, labels and color accents
distinguish model purposes without relying on color alone. Results use aligned
rows on wide screens and stack on narrow screens. Each separates model identity,
download size, parameters/popularity, memory guidance, and actions. **Catalog
only** explicitly identifies missing runners; **Set up access** opens
gated-model details and **Choose file** opens GGUF selection. Clicking a model
name or **Details** opens a summary of sizes and compatibility, with labels and
file inventory under expandable sections. Advanced license, format and
evaluation filters remain available.

Selected-download bytes describe Servus's import file selection. For unsupported
tasks, weight-file totals may include multiple variants; unknown file sizes
remain unknown. Open Details for individual files and the model card. Estimated
working memory is separate from download size. Recommendations require a
compatible importer, estimated memory headroom and ungated access; they do not
assert quality or licensing suitability. Publishers control model licenses; the
MIT application license does not relicense weights.

## Quality

The database reads structured publisher `model-index` evaluations. Select a
named dataset/metric, optionally set a minimum score, and sort higher or lower
first. There is no imposed 100-point ceiling. Values retain the source
benchmark's original scale. Error rates often favor lower numbers. Missing
evaluations are **unrated**, not zero. Compare evaluation conditions on the
source model cards; results are publisher claims and not independently verified
by Servus. There is deliberately no invented universal ranking across speech,
text and image tasks.

## Downloads and refresh recovery

Supported standard safetensors text and Diffusers image candidates use the
existing download/import queue, pinned to the cached commit revision. The normal
importer validates architecture, tokenizer, chat template, quantization and
required files before installing. Unsupported formats/tasks are labeled
**Catalog only** and link to the source. Servus runs the speech models listed in
[Voice](voice.md); other speech models are shown for information. Gated repositories require a read token and publisher access.
Tokens are not stored with retry inputs.

Refreshes run on the download lane, can be cancelled in the database or
Activity, and have saved retry inputs. Failed entries retain their earlier
metadata and report per-repository errors. Successfully refreshed entries
survive partial failure or cancellation. A refresh updates up to 100 entries,
prioritizing starters and the least recently refreshed cached entries. All
catalog records/preferences are included in workspace database backups.

## Local endpoints

| Method | Route                      | Purpose                                                                 |
| ------ | -------------------------- | ----------------------------------------------------------------------- |
| GET    | `/api/catalog`             | Cached entries, fit estimates, installed/download status, refresh state |
| POST   | `/api/catalog/refresh`     | Optional `query`, `task`, `search`, or `repos`; returns a queued job    |
| PUT    | `/api/catalog/preferences` | `auto_refresh` boolean                                                  |
| POST   | `/api/catalog/install`     | `repo`, optional transient `token`; returns a normal download job       |

Mutations use the existing local client/origin protections. Fetching metadata
never executes repository code. Responses are bounded to 8 MiB with
connection/read timeouts. The provider is replaceable for tests.

References:
[Hugging Face model cards and metadata](https://huggingface.co/docs/hub/model-cards),
[structured evaluation metadata](https://huggingface.co/docs/huggingface_hub/v1.27.0/en/guides/model-cards),
[Hub model API](https://huggingface.co/docs/huggingface_hub/en/package_reference/hf_api).
