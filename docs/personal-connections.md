# Personal input connections

[All guides](README.md) · [Home](../README.md)

**Create → your project → Connections** adds an optional read-only IMAP mailbox to a project.
Enter the provider's public IMAP hostname, username, folder and app password.
TLS is mandatory. Choose session-only credentials or the operating system's
secure credential store when available. No password is stored in the catalogue,
sent to the model, placed in task arguments or included in a backup.

Use **Test connection** to check authentication and folder access. It reads at
most one message preview without changing mailbox flags. Follow the check in the
compact task indicator. Create a **Recurring report** in Tasks, select the
mailbox under inputs, and write the report instructions. The model sees the
selected message text, so choosing a hosted model sends that input to that
provider under the existing provider settings.

Reads use IMAP read-only selection and BODY.PEEK. They do not mark messages as
read, send, delete or move them. Servus reads a bounded raw message prefix,
which can contain attachment bytes, but does not extract, save or expose
attachment files to the model. A task reads at most the newest 20 messages with
bounded text previews. Its optional query filters those previews; it is not a
full-mailbox search. Large messages may be partial. The run captures its source
text and references for review. Server-side OAuth enrollment and provider
account setup remain outside Servus; use an app password where your provider
supports it.

Turn a connection off to revoke future reads, or remove it with its name
confirmation to remove its saved credential. Project deletion also removes its
connection credentials before removing project files. An unavailable secure
store blocks that removal until it can be unlocked. Restored definitions are
disabled and require reconnection on the new installation.

## MCP inputs

Tasks can select a discovered MCP tool already enabled for the selected model.
Only tools explicitly reporting `readOnlyHint: true`, without a destructive hint
or confirmation requirement, are listed. The task stores the exact tool identity
and JSON input. Runtime rechecks the current connection/model/tool grant. The
annotation is the server's declaration; install only servers you trust. Sandbox
MCP input is not supported by this shortcut; use the existing bound
workflow-agent path for isolated MCP.

## Folder and repository inputs

Folder inputs require an explicit project grant. They are read-only and bounded;
generated output folders and common credential names are excluded. Revocation
stops future reads. A repository source supplies the project-owned code copy,
not an unrestricted host filesystem. Backups preserve results but restore folder
grants, mailbox access and schedules with execution disabled.
