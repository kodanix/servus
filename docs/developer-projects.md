# Developer projects

[All guides](README.md) · [Home](../README.md)

Open **Create → your project → Code**, choose a local source folder, select Python or Node.js
and import a project copy. Servus reads bounded UTF-8 source files and creates a
saved isolated workspace snapshot. The original folder is not modified by edits
in Servus. Common credential files, linked paths, dependencies and build folders
are excluded. Review the imported files before using a hosted model; exclusion
rules cannot identify every possible secret embedded in source text.

Search the copied files, select a file, edit it and choose **Preview edit**.
Review the diff before **Apply to project copy**. Every patch carries the
original content hashes, so an intervening change is rejected. **Undo edit**
also checks the current file state before restoring previous text. **Export
patch** produces a patch for review/application with your existing Git tools.
There is no implicit commit or push.

**Git status** and **Source diff** inspect the original source folder read-only
when Git is installed. These commands do not execute repository hooks or
external diff/text conversion programs. Git is not required for ordinary chat,
document tasks or code-copy editing.

**Original folder access → Disconnect source** revokes those external reads
without removing the saved copy. **Reconnect source** verifies an explicitly
selected original path and leaves the copy unchanged. Restored backups require
this reconnection; they cannot silently regain access to an old folder.

**Open isolated workspace** opens the existing Project Workspace interface.
Prepare the supported environment, review dependency URLs/hashes and run an
explicit command there, such as `python3 -m unittest` for a standard-library
test suite. Docker/Podman is optional external setup. Workspaces are CPU-only,
have bounded memory/time/storage and no host-folder mount. Network is off during
task execution; supported dependencies are prepared separately. A source import
does not automatically execute its install scripts or tests.

To let the assistant inspect or edit code, bind this workspace in **Chat
settings → Tools & workspace** and enable its assistant access. Existing
workspace file/run tools keep those permissions. `search_repository` reads the
bound copy, and `propose_repository_patch` creates a reviewable proposal; the
patch tool cannot apply it. File hashes and explicit workspace ownership are
checked by the same services used by the UI.

Source imports currently support up to 500 files, 512 KiB per source file and 32
MiB overall. Workspace snapshot limits still apply. Binary assets and huge
repositories need a smaller source selection. After restoring a backup, the
original source binding is disabled; project copies remain readable and their
execution environment needs preparation again.
