# Private workflow environments and capability adapters

[All guides](README.md) · [Home](../README.md)

New workflows created in the UI, through the assistant or through the ordinary
create API get `dedicated_environment: true`. Each owns a distinct code
workspace. A workflow can use a selected project, or Servus creates a project
with its name. Two workflows can share a project but cannot share their owned
code workspace. Runs get separate artifact folders. Shared model weights remain
in the main model library.

Legacy saved graphs retain their prior bindings. In Automation, expand **Legacy
workspace settings**, choose **Use a private environment**, then Save. This
creates an empty private workspace; existing workspace source files are not
copied implicitly. Existing graphs are not silently rewritten during an upgrade.
The explicit `dedicated_environment: false` legacy format is retained for
compatibility.

## Execution architecture

```mermaid
flowchart TD
    Chat[Chat assistant] --> Tools[Typed tools and permissions]
    UI[Automation editor] --> Services[Workflow application services]
    Tools --> Services
    Services --> Env[Workflow environment ownership]
    Env --> Project[Project and per-run artifacts]
    Env --> Workspace[Private source snapshots and recipe]
    Services --> Scheduler[Durable job scheduler]
    Scheduler --> Inference[Shared supervised inference process]
    Scheduler --> Sandbox[Bounded Docker or Podman workspace]
    Sandbox --> Output[Validated output snapshots]
    Output --> Project
    Tools --> Broker[External capability adapters]
    Broker --> Web[Existing web and download services]
    Broker -. planned .-> Email[Account-scoped email adapter]
    Broker -. planned .-> Widget[Desktop widget viewer]
    Broker -. planned .-> Video[GPU video job adapter]
```

`modules/automation/environments.py` owns binding rules; composition injects
Projects and Sandboxes. HTTP routes and assistant tools call the same services.
Save commits project/workspace/workflow metadata and their file-write intents
together. A failed transaction cannot expose a half-bound workflow. A process
crash during initial directory creation may leave an empty, unregistered
directory; it never becomes permission to execute a workspace. File mirrors are
replayed from committed intents on restart.

The persisted `environment_binding` contains local project/workspace IDs and is
separate from the portable workflow definition. Code/agent/output steps are
bound to those IDs. Cross-project outputs and foreign workspace substitutions
are rejected when updating/running a dedicated workflow. Re-saving is
idempotent. Frozen run definitions retain their binding. Agents receive the
workflow's workspace for that run; their reusable definition is not modified.

Containers are for **generated code**. Model inference remains in the existing
shared, supervised inference process with serialized hardware access.
Model-organization nodes intentionally edit the shared model catalogue through
typed services. A project is a logical ownership boundary, not a separate
operating system.

Sandbox execution retains existing restrictions: fixed Python/Node templates,
bounded CPU/RAM/time, read-only container root, dropped privileges, no container
network, no host bind mounts or raw host shell, and validated snapshot
import/export. Dependencies go through the existing bounded HTTPS/checksum
preparation path. Docker/Podman and their host broker are part of the trusted
boundary; containers share a kernel and are not equivalent to virtual machines.
[Docker security model](https://docs.docker.com/engine/security/),
[Podman run controls](https://docs.podman.io/en/latest/markdown/podman-run.1.html).

## What the assistant can do now

1. `save_workflow` creates a typed graph and defaults new graphs to private
   environments.
2. `workflow_environment` returns the binding, path, status and an explicit
   capability report.
3. `open_workflow_workspace` binds an enabled in-app chat to that workflow's
   workspace and download project.
4. Existing `workspace_write_file`, `workspace_configure`, `workspace_prepare`,
   `workspace_run` and result tools build/run Python or Node code there.
   Preparation/execution remain durable jobs; queued is not completed.
5. `preview_workflow` and `run_workflow` validate and execute the graph.
   Existing web/browser/download tools and explicitly configured MCP tools
   provide external data through their own permission boundaries.

The bind tool cannot grant access to incoming MCP clients or change an agent's
permissions. Workspace access can still be revoked from Projects. Agents can
only use the intersection of their saved permission list and the run's captured
permissions. Secrets are not included in the portable environment binding.

Plain JSON export and workflow-package export drop owned machine IDs. Imports
allocate new local environments. Packages retain locked model/dependency
references; imported agent definitions remain disabled with empty tool grants
until configured. Sharing a graph is not transferring permission to an account
or computer.

## Additional adapters required for the examples

| Capability                             | Implemented here                                           | Adapter contract / next implementation                                                                                                                                                                         |
| -------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Python/Node app logic                  | Yes, isolated CPU workspace and snapshots                  | Use existing workspace tools and bounded recipes                                                                                                                                                               |
| Public web, downloads, browser actions | Existing application tools                                 | Results enter the workflow's project; container network stays off                                                                                                                                              |
| Email account access                   | No built-in connector; configured MCP tools can provide it | Host credential broker, account ID, read-only OAuth scopes, bounded message IDs/body fields, pagination cursor; never put tokens in prompts, packages or container files                                       |
| Desktop widget                         | No native widget host                                      | Read a validated `widget.json` artifact with version, text/rows, refresh time; a small native viewer renders data and provides an explicit Close control; no arbitrary script or shell execution in the viewer |
| Automatic schedules                    | Not yet; manual triggers remain                            | Persist trigger/timezone/cursor, deduplicate scheduled run keys, set missed-run policy and maximum concurrency; pause and revoke controls in the UI                                                            |
| GPU video/face transformation          | No GPU video adapter                                       | Explicit task/model manifests, pinned model/code dependencies, media input/output contracts, VRAM admission, cancellation, provenance and export metadata; reuse the shared hardware scheduler                 |
| Arbitrary installed desktop apps       | No                                                         | Add narrow, inspectable adapters individually; never treat a prompt as unrestricted host-code permission                                                                                                       |

For **email → desktop widget**, the intended flow is a read-only email adapter →
summarize with the selected model → validate/write widget JSON → publish to the
widget viewer. Retrieval cursors and scheduling state belong to the workflow, so
retries do not duplicate work. Account connection and viewer installation are
explicit setup steps; the model can explain missing capabilities and construct
the rest of the graph without pretending the adapters exist.

For **video transformations**, the model should select a supported manifest
rather than invent an arbitrary container image and privileged GPU flags. The
manifest declares input media, processor/model version, required memory, output
format and supported controls. A GPU adapter manages the runtime and produces
files in the owned project. A CPU workspace alone is not presented as a working
video-generation engine.

## Validation boundaries

Integration checks cover distinct ownership, idempotent saves, rejecting foreign
bindings, exporting without machine IDs, importing with fresh IDs and
restricting chat binding. Browser checks cover the environment panel and the
normal save/preview/run flow. Existing sandbox tests cover command construction,
snapshot path/symlink checks, grants and cancellation. No email account, desktop
widget service or video adapter was installed or executed as part of this
change.
