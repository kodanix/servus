# Servus documentation

[Home](../README.md) · [Downloads](https://github.com/kodanix/Servus/releases) ·
[Contributing](../CONTRIBUTING.md)

You do not need to read every guide to use Servus. Start with installation and
one useful task; open the model, tool and developer references when you need
them.

## Start here

| Your next step                        | Guide                                                                         |
| ------------------------------------- | ----------------------------------------------------------------------------- |
| Go from download to your first answer | [Getting started](getting-started.md)                                         |
| Pick a model that suits your computer | [Choosing a model](choosing-a-model.md)                                       |
| Get quick answers                     | [Frequently asked questions](faq.md) · [Glossary](glossary.md)                |
| Install, update or uninstall the app  | [Installation, updates and uninstall](desktop.md)                             |
| Find something useful to do           | [Everyday examples](everyday.md)                                              |
| Solve a problem                       | [Troubleshooting](troubleshooting.md)                                         |
| Find or back up your saved work       | [Where files live](workspace-files.md) · [Backup and recovery](operations.md) |

## Chat and everyday work

| Guide                                | What it covers                                                             |
| ------------------------------------ | -------------------------------------------------------------------------- |
| [Chat](text.md)                      | Conversations, profiles, edit/retry, branches and sharing selected history |
| [Voice](voice.md)                    | Reading texts aloud, sound files and the words of a recording              |
| [Voice dictation](dictation.md)      | Microphone setup, live draft text and local speech processing              |
| [Files](files.md)                    | Making and reading Excel, Word, PowerPoint, PDF, CSV and sound files       |
| [Documents](documents.md)            | Importing files, asking questions and checking source references           |
| [Saved tasks](tasks.md)              | Templates, repeated work, schedules and result history                     |
| [Projects](projects.md)              | Templates, folders, archives, restoration and permanent deletion           |
| [Bulk actions](bulk-actions.md)      | Selecting, organizing and removing multiple items                          |
| [Appearance and controls](design.md) | Themes, feature colors, responsive layouts and animations                  |

## Models, memory and performance

| Guide                                                    | What it covers                                                    |
| -------------------------------------------------------- | ----------------------------------------------------------------- |
| [Choosing a model](choosing-a-model.md)                  | One-click models, what the ratings mean and memory guidance       |
| [GGUF imports](gguf.md)                                  | Selecting a quantized file and understanding runner compatibility |
| [Model database](model-database.md)                      | Catalogue filters, labels, download sizes and recommendations     |
| [Automatic context](automatic-context.md)                | Hardware-aware sizing, compaction and manual overrides            |
| [System usage](resource-usage.md)                        | Low, Moderate and High allocation settings                        |
| [Performance](insights.md)                               | Storage paths, resource readings and hardware measurements        |
| [Performance and languages](performance-localization.md) | Measured model profiles, responsiveness and localization behavior |
| [Image LoRA training](training.md)                       | Supported models, datasets, requirements and reproducibility      |

## Assistant, automations and connections

| Guide                                                 | What it covers                                                       |
| ----------------------------------------------------- | -------------------------------------------------------------------- |
| [Assistant](assistant.md)                             | Supported actions, permissions, deletion confirmation and run limits |
| [Web tools](web-tools.md)                             | Search, webpages, downloads, browser actions and screenshot text     |
| [Skills, Chat Tools and MCP](extensions.md)           | Discovering tools, organizing extensions and enabling access         |
| [Automations](automation.md)                          | Connecting steps, running automations and inspecting results         |
| [Share an automation](workflow-packages.md)           | Exporting and importing portable packages                            |
| [Automation environments](automation-environments.md) | Project binding, isolation and capability limits                     |
| [Cloud AI and containers](providers-workspaces.md)    | Hosted models, credentials and Docker/Podman workspaces              |
| [Personal connections](personal-connections.md)       | Selected folders, read-only mailbox inputs and MCP inputs            |
| [Developer projects](developer-projects.md)           | Reviewing a code copy, patches and optional isolated test runs       |

## Build and contribute

| Reference                                               | What it covers                                                   |
| ------------------------------------------------------- | ---------------------------------------------------------------- |
| [Contributing](../CONTRIBUTING.md)                      | Local setup, checks and preparing public source                  |
| [Architecture](architecture.md)                         | Folder ownership, shared services and dependency rules           |
| [Feature recovery boundaries](everyday-architecture.md) | Queues, durable records and restart behavior                     |
| [MCP server reference](mcp.md)                          | Connecting a client and discovering tool schemas                 |
| [Benchmark methodology](benchmark-methodology.md)       | Workloads, formulas and measurement limitations                  |
| [Shared UI controls](ui-controls.md)                    | Reusable selection controls and accessibility checks             |
| [Translation maintenance](localization.md)              | Message catalogues, coverage checks and language review          |
| [Branding](branding.md)                                 | The mascot, source artwork and generated icons                   |
| [Release validation](validation.md)                     | Test commands and the limits of current verification             |
| [Open source and licenses](open-source.md)              | Application dependencies, model licenses and external components |

Machine-readable references: [MCP tools](mcp-tools.json),
[Python dependencies](python-dependencies.json),
[frontend dependencies](frontend-dependencies.json). These are reference
inventories, not first-run instructions.

## Screenshots and documentation changes

The README uses the real interface in disposable workspaces. The project name
shown in screenshots is an example. Screenshots must not include personal chats,
imported files, account details, credentials or user-specific paths. Use
descriptive image text and explain any demo content; do not imply a screenshot
proves model quality or speed.

Keep the README focused on getting started and choosing a task. Put detailed
behavior and limitations in the matching guide, then link it here. Update that
guide when a feature changes; keep generated references generated. Describe
release changes in the corresponding GitHub release notes.
