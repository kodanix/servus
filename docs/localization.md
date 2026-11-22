# Translation maintenance

[All guides](README.md) · [Home](../README.md)

Servus supports English (`en`), Hungarian (`hu`), Spanish (`es`), French (`fr`),
Portuguese (`pt`), Chinese (`zh`), Hindi (`hi`), Arabic (`ar`), Bengali (`bn`),
Russian (`ru`) and Urdu (`ur`). Settings contains a searchable language picker.
Changing language saves the preference and reloads the interface while saved
drafts and backend tasks remain available. The desktop shell uses the same
catalog for startup, application menus, microphone permission and folder
dialogs; it also remembers the choice across restarts. Arabic and Urdu use
right-to-left layout.

The current catalogs contain **3,474 source messages**. Corrections include
navigation, task/model categories, project templates, workflow status, bundled
extension labels, hardware guidance, chat context, permission/billing warnings,
deletion dialogs and desktop startup. Hungarian received an additional pass over
the main pages and conversation settings. Search, system-usage controls and the
Chat Tools directory are covered in every locale. Expanded raw tool definitions
preserve the server's original identifiers, descriptions and schemas. This is a
maintenance and coverage pass, not native-speaker certification of every entry
in every language. Older long-form diagnostics still benefit from
language-specific review.

## Ownership and preservation

| Content                                                                         | Handling                                                          |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| UI labels and complete application sentences                                    | `t(source, values)` and the selected catalog                      |
| Known backend status/error text                                                 | `serverText()` with exact catalog entries or registered templates |
| Built-in model categories and unchanged bundled guide metadata                  | Translate for display; keep stored values stable                  |
| Custom extension names, user chat/document text, prompts and code               | Preserve exactly                                                  |
| Model/repository identifiers, paths, commands and required confirmation phrases | Preserve exactly; interpolate into a translated sentence          |
| Unknown provider/dependency diagnostics and logs                                | Preserve the original diagnostic                                  |

Translation happens locally through static catalogs. No user content is sent to
a translation provider. UI language does not change speech recognition or
instruct a chat model to answer in that language.

`frontend/src/shared/i18n/bootstrap.ts` loads only the chosen locale before
feature modules evaluate their labels. Catalogs live in
`frontend/src/shared/i18n/locales/`. `desktop/src/localization.cjs` reads those
same catalogs; desktop packaging includes them under `locales/`. Language
preference IPC uses the existing trusted desktop bridge. The installer identity,
update verification and uninstall behavior are unchanged.

## Adding or correcting text

1. Wrap application-authored labels in `t()`. Use complete sentences with named
   values, such as `t("Projects restored: {count}.", { count })`. Avoid English
   suffixes and translated sentence fragments. Pass stable identifiers as values
   rather than translating them.
2. Run `node scripts/localize-ui.cjs` from the repository root to refresh the
   English source catalog. It does not edit UI source unless explicitly passed
   `--write`; manual source edits are preferable for sentences and dynamic
   metadata. `--check` is read-only.
3. Prepare a UTF-8 JSON object mapping each exact English key to ten translated
   strings, in the order listed in `scripts/ui-terminology.json`: **hu, es, fr,
   pt, zh, hi, ar, bn, ru, ur**. Every translation must preserve the source's
   named placeholders. To correct one existing language, use a source-to-string
   object and pass `--locale=hu` (or another supported non-English code).
4. Apply the reviewed file:
   `node scripts/apply-reviewed-translations.cjs path/to/review.json`. The
   helper validates the whole input before writing, updates catalogs and
   terminology entries, preserves whitespace variants, and updates existing
   overrides for the corrected keys. Other languages remain unchanged for a
   single-language correction.
5. Run the checks below and inspect the affected screens. Check the meaning of
   negation, permission scope, costs and destructive actions; key parity alone
   cannot detect a mistranslation.

For new stable backend messages, refresh
`frontend/src/shared/i18n/server-messages.json` with
`python scripts/extract-server-messages.py`, then refresh the source catalog.
Add variable status sentences to `server-templates.json` and use `serverText()`
at the display boundary. Its anchored, bounded matching preserves values and
does not translate arbitrary prose. Never pass model responses or user documents
through it.

`scripts/ui-terminology.json` contains maintained terms and existing locale
overrides. Overrides have priority when running
`python scripts/apply-ui-terminology.py`; corrections should update that source
as well as the generated locale. Technical names such as API, MCP, LoRA, GGUF
and CUDA retain their spelling. A required phrase such as `DELETE OLD COPIES`
must stay exactly as the validation expects.

The optional `python scripts/translate-ui.py` only suggests translations for
missing keys in a separate draft directory. It refuses an output location inside
the shipped catalogs. Machine suggestions must be reviewed and explicitly
applied. Do not use draft generation as a replacement for a wording review.

## Checks

```sh
npm --prefix frontend run localization:check
npm --prefix frontend run test:unit
npm --prefix frontend run build
npm --prefix desktop test
cd frontend
npx playwright test tests/localization-coverage.spec.ts tests/performance-localization.spec.ts
```

Source checks detect known untranslated literal patterns and missing source
keys. Unit checks require every locale to contain every source key with
unchanged placeholders, preserve required confirmation phrases, and verify
backend-template values and customized extension metadata. Desktop checks cover
shared catalogs, language preference persistence, fallback and retry-state
direction.

Browser checks cover the main pages, project templates, model database/details
and hardware guidance in all ten non-English locales. Settings checks include
all eleven locales, narrow screens, RTL and selected accessibility checks. The
English-fallback scan excludes user content and technical identifiers and only
detects exact known source labels; it is not a general language detector or a
proof of translation quality. Inspect screenshots and ask native speakers to
review wording before claiming complete linguistic validation.
