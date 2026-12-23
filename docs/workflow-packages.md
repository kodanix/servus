# Share a workflow

[All guides](README.md) · [Home](../README.md)

Use **Automations → … → Save as a file** for portable JSON or a `.servusflow` ZIP. These
include the graph, prompts, parameters and declared model/LoRA requirements.
Agents and skills are readable definitions. Credentials, chat history, run logs
and local permission grants are excluded. Legacy JSON remains available for
older installations but retains local resource IDs.

Use **Automations → Open a file** to review the contents, choose a destination project
and map any local models, API connections or workspaces. **Import only** keeps
setup progress. **Prepare and import** downloads missing pinned model
requirements using the normal download queue. Neither button runs the workflow.
Open it, configure imported agents/skills, review the graph, then choose
**Run**.

Stopped preparation is available in **Recent imports**. Completed downloads are
kept. Failed runs can resume from recorded completed steps when their effects
are known; uncertain paid/container effects and partially executed agents are
not automatically replayed.

The initial bundle format supports small inventoried source/sample files, not
model weights. Files are retained and can be exported again, but are not
automatically staged into workspaces. MCP and environment definitions are
inspectable and inactive; configure the corresponding runtime/permissions
locally. An unchanged import preserves its original dependency lock and assets.
Exports report when an edit cannot safely preserve an attached asset set.

See the [format, API and recovery reference](../schemas/README.md),
[JSON Schemas](../schemas/) and
[three example workflows](../examples/workflows/README.md). API model setup and
isolated code execution are covered in
[connections and workspaces](providers-workspaces.md).
