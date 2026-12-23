# Everyday work in Servus

[All guides](README.md) · [Home](../README.md)

Install Servus, download the recommended model and start in Chat. **Tasks**
provides a guided starting point when you want a repeatable result. Advanced
model settings, graph editing and containers are optional.

## A first useful result

1. Open **Tasks** and choose **Write something**, **Translate or polish** or
   **Notes to actions**.
2. Choose a project (or create one in Projects), select an installed model and
   enter the request.
3. Run it, review the draft, then copy or export the result. Save and pin it to
   repeat the same task later.

For a document question, open **Create → your project → Documents**, drop a PDF, Word
document, spreadsheet or text file and wait for indexing. Select the files and
choose **Ask about files**, **Summarize** or **Compare**. The chat draft shows
its selected sources. Source references open the original file version; a
changed source requires reindexing. Results remain model-generated drafts, and
excerpts are a bounded selection rather than a promise that every page was
considered.

## Useful examples

| Person                      | Starting task                        | Result to review                                                          |
| --------------------------- | ------------------------------------ | ------------------------------------------------------------------------- |
| Everyday user               | Dictate notes, then Notes to actions | Summary and action list, with no automatic sending                        |
| Student                     | Ask my documents                     | Answer with source passages from selected course materials                |
| Freelancer                  | Prepare a proposal                   | Scope and deliverables from a brief; missing prices remain unfilled       |
| Small business owner        | Compare documents                    | Differences between supplier quotes, with source references               |
| Office worker               | Review a table                       | Exact row counts, missing values and unambiguous decimal summaries        |
| Personal assistant workflow | Recurring report + mailbox input     | Reviewable digest of recent messages while Servus is open                 |
| Programmer                  | Project → Code                       | Searchable project copy, reviewable edits and optional isolated test runs |

## Shortcuts and controls

- **Ctrl+K** opens workspace search for chats, projects, tasks, document names
  and settings.
- The microphone writes into the draft with a short delay. **Send/Enter** stops
  recording, finishes transcription and sends the complete draft once; speaking
  alone never sends. **Ctrl+Shift+Space** toggles dictation when supported by
  the active Chat interface.
- **Settings → General** optionally registers a desktop shortcut that
  opens Chat and focuses the draft. It never starts the microphone.
- Save a completed model reply as a task using its bookmark action. Task inputs,
  settings and schedules remain editable.
- The compact task indicator shows background progress, stop controls and useful
  errors. Tasks also have their own run history.

## What remains optional

Local chat, documents, saved tasks and table review need no company account.
Mailbox access requires your provider's IMAP setup/app password. API models
require a provider key. Code execution requires Docker or Podman and a prepared
supported environment. Git is optional for source status/diffs; importing and
reviewing the project copy still works without it.

Schedules run only while the Servus backend is open. They do not install an
operating-system service or wake a sleeping computer. Closing only a source-mode
browser tab leaves its backend running; quitting the desktop app stops it.

The application has no enterprise identity system, shared account administration
or multi-tenant server. Each installation is a personal workspace. The local app
does not automatically send email, publish code, push Git commits, execute
arbitrary host commands or create an always-on desktop widget.

See [Tasks](tasks.md), [Documents](documents.md),
[personal connections](personal-connections.md),
[developer projects](developer-projects.md) and [installation](desktop.md).
