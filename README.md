<p align="center">
  <img src="frontend/public/mascot.png" width="88" height="88" alt="Servus, a friendly blue-jacketed assistant">
</p>

<h1 align="center">Servus</h1>

<p align="center"><strong>Your models. Your workspace. Local AI made simple.</strong></p>

<p align="center">
  <img src="docs/assets/project-badges.svg" width="496" height="34" alt="Local AI · MIT licensed · Windows and Linux">
</p>

<p align="center">
  <a href="docs/getting-started.md">Get started</a> ·
  <a href="docs/faq.md">FAQ</a> ·
  <a href="docs/README.md">Documentation</a> ·
  <a href="https://github.com/kodanix/Servus/releases">Downloads</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

Servus is a free, open-source desktop app that runs AI on your own computer.
Install it, download an open model with one click and start chatting. No
account, no subscription and no technical knowledge needed, and it works
offline once a model is downloaded.

- **Ask for a thing, get the thing.** Say _"make an Excel table of my monthly
  budget"_ and an Excel file appears in the chat, with totals and a chart. The
  same works for Word documents, PDFs, presentations and pictures.
- **It does the work itself.** Servus searches the web, checks the weather,
  calculates, reads your files, downloads models and answers when it is done.
- **Private by default.** Local models run on your computer; your chats and
  files stay on your disk.
- **Made for everyone.** Plain words, one menu, and models rated for _your_
  computer: "Runs well", "Slow" or "Too large".
- **Open models, one click.** Qwen3 models without a content filter, in five
  sizes, or any compatible GGUF model from Hugging Face. Prefer a cloud model?
  Paste your own API key.

New to local AI? Follow the **[step-by-step getting started guide](docs/getting-started.md)**
or read the **[FAQ](docs/faq.md)**.

## Quick start

**Install → Open → Download a recommended model → Start chatting.**

| Your computer                   | Download         | Open with                        |
| ------------------------------- | ---------------- | -------------------------------- |
| **Windows x64**                 | `.exe` installer | The Windows setup wizard         |
| **Linux x64 · Ubuntu / Debian** | `.deb` package   | Your software manager            |
| **Linux x64 · portable**        | `.AppImage`      | Make it executable, then open it |

**[Browse releases and downloads →](https://github.com/kodanix/Servus/releases)**

If a package has not been published for your platform yet, use
[source setup](#run-from-source). Platform requirements and current validation
limits are in the [installation guide](docs/desktop.md) and
[release checks](docs/validation.md).

1. Open **Servus** after installation.
2. Press **Download and start** to get the model that fits your computer (or
   choose the smaller one, or use your own model or API key).
3. Write what you need. Servus picks the right tool and shows every step.
4. Want a different model? Open **Models** and press **Download** on any model
   in the list. [Choosing a model](docs/choosing-a-model.md) explains the
   options.

<p align="center">
  <a href="docs/assets/first-chat.png"><img src="docs/assets/first-chat.png" width="900" alt="A Servus chat: the user asks for an Excel table of a monthly budget, and the finished Excel file appears in the answer, ready to open."></a>
</p>
<p align="center"><sub>Ask for an Excel table and get an Excel file. The model runs on your own computer.</sub></p>

<p align="center">
  <a href="docs/assets/first-run.png"><img src="docs/assets/first-run.png" width="900" alt="The first start of Servus: a friendly assistant offers the best model for this computer and a smaller, quicker one."></a>
</p>
<p align="center"><sub>First start: one button. The suggestion depends on your hardware.</sub></p>

<p align="center">
  <a href="docs/assets/create.png"><img src="docs/assets/create.png" width="900" alt="The Create page with tiles for pictures, an Excel table, a document, a presentation, your own picture style and automations."></a>
</p>
<p align="center"><sub>Create: pick what you want to make.</sub></p>

<p align="center">
  <a href="docs/assets/chat-models.png"><img src="docs/assets/chat-models.png" width="900" alt="The Servus Models page: installed chat models and free models to download, each rated for this computer."></a>
</p>
<p align="center"><sub>Add more open models with one click. Each is rated for your computer.</sub></p>

<p align="center">
  <a href="docs/assets/task-result.png"><img src="docs/assets/task-result.png" width="900" alt="A Servus task that turns pasted party notes into a summary, decisions and an action list using a local model."></a>
</p>
<p align="center"><sub>Tasks turn rough notes into a summary, decisions and actions. Save a task once and reuse it.</sub></p>

The desktop package includes Python and application dependencies. The first
model download needs internet access; downloaded local models can chat offline.
Published desktop releases support automatic updates. Normal uninstall keeps
your chats, projects and models.

> [!NOTE]
> Windows may say **"Windows protected your PC"** because Servus is not yet
> code-signed. Click **More info**, then **Run anyway**. Each release lists
> `SHA256SUMS.txt` so you can check the file. GPU drivers, Docker/Podman and
> external API accounts have their own setup. See
> [installation, updates and uninstall](docs/desktop.md).

The menu has four places: **Chat**, **Create**, **Files** and **Models**.
**More** opens the rest: Tasks, Automations, Train, Add-ons and Performance.

## Make something useful

| You want to…                        | How                                                                    | Guide                                     |
| ----------------------------------- | ---------------------------------------------------------------------- | ----------------------------------------- |
| **Get an answer or a text**         | Write in Chat. Edit your message, ask again or branch the conversation | [Chat](docs/text.md)                      |
| **Make an Excel, Word or PDF file** | Ask for it in Chat. The file appears in the answer and under Files     | [Files](docs/files.md)                    |
| **Ask about your own files**        | Drop a PDF, Word, Excel or CSV file into the chat                      | [Files](docs/files.md)                    |
| **Make pictures**                   | Ask in Chat, or open Create for all settings                           | [Pictures and projects](docs/projects.md) |
| **Listen or write down speech**     | Press the speaker under an answer, or add a recording to a chat        | [Voice](docs/voice.md)                    |
| **Know something current**          | Ask. Servus searches the web and names its sources                     | [Assistant](docs/assistant.md)            |
| **Repeat something**                | Save a task and let Servus do it on a schedule                         | [Tasks](docs/tasks.md)                    |
| **Let steps run one after another** | Start from a ready-made automation                                     | [Automations](docs/automation.md)         |
| **Teach a style or a character**    | Train with your own pictures (needs an NVIDIA graphics card)           | [Train](docs/training.md)                 |
| **Use ChatGPT, Claude or others**   | Models → Cloud AI: choose the service, paste your key                  | [Cloud AI](docs/providers-workspaces.md)  |

## Your models, your settings

- **Choose compatible models.** GGUF chat uses llama.cpp; supported Transformers
  models use safetensors. Image adapters cover SD 1.x, SDXL and FLUX.1, with
  compatible LoRAs. Catalogue listings do not guarantee runner support.
  [Compatibility](docs/gguf.md) · [Image training](docs/training.md).
- **Let Servus fit the hardware.** Automatic context sizing considers the model
  and available memory. Choose **Low**, **Moderate** or **High** system usage;
  keep manual controls when you need them.
  [Memory and context](docs/automatic-context.md) ·
  [System usage](docs/resource-usage.md).
- **Make it comfortable.** Dark, light and system themes; eleven interface
  languages including Hungarian; ten voices, optional microphone dictation and a desktop
  quick-capture shortcut. [Appearance](docs/design.md) ·
  [Dictation](docs/dictation.md).
- **Keep work portable.** Back up your workspace, inspect storage paths, move
  the model library through a checked workflow and share automation packages.
  [Backup and recovery](docs/operations.md) ·
  [Workflow sharing](docs/workflow-packages.md).

## Privacy and control

Local model inference runs on your computer. Conversations and project files are
saved locally. Other chats are excluded from a conversation's model input unless
you explicitly share them.

Every chat is an agent. Requested supported actions (web search, downloads, project setup) run
automatically; folders on your computer need your permission and permanent
deletion needs confirmation. API models send selected
context to their provider. Web tools and external MCP connections make network
requests when used. This is a personal workspace, not a multi-user
access-control system.

Servus has no subscription or application analytics. Keep your data, model
weights, logs and credentials out of source control; the repository includes
ignore rules and a
[release-source check](CONTRIBUTING.md#prepare-public-source).

<details>
<summary><strong>How chat memory and long tasks work</strong></summary>

Conversations survive closing the app. Each reply receives the earlier completed
turns that fit its context. Automatic compaction is on by default: it omits
older turns or shortens tool results in the working input while preserving the
full saved history. It does not generate a summary or provide unlimited memory.

Sending a message selects the local model that stays loaded. Opening a different
chat alone does not switch it. Idle unloading is optional; **Unload now**
releases it manually.

Agent step/time budgets, model context limits, errors and the 250-turn
conversation limit can still stop work. Completed results remain saved;
interrupted tasks are not silently replayed. [Chat controls](docs/text.md) ·
[Context policy](docs/automatic-context.md) ·
[Run limits](docs/assistant.md#run-limits).

</details>

## Find your next step

| I want to…                                      | Open                                              |
| ----------------------------------------------- | ------------------------------------------------- |
| Install Servus and send my first message        | [Getting started](docs/getting-started.md)        |
| Pick a model that suits my computer             | [Choosing a model](docs/choosing-a-model.md)      |
| Get quick answers (privacy, cost, requirements) | [FAQ](docs/faq.md) · [Glossary](docs/glossary.md) |
| Get my first useful result                      | [Everyday guide](docs/everyday.md)                |
| Fix a slow reply, failed import or full context | [Troubleshooting](docs/troubleshooting.md)        |
| Browse all user and developer guides            | [Documentation index](docs/README.md)             |
| Understand the implementation                   | [Architecture](docs/architecture.md)              |
| Check release readiness                         | [Validation](docs/validation.md)                  |

## Run from source

Source setup needs [uv](https://docs.astral.sh/uv/getting-started/installation/)
and [Node.js](https://nodejs.org/) 22 or newer. Clone the repository:

```sh
git clone https://github.com/kodanix/Servus.git
cd Servus
```

<details>
<summary><strong>Windows</strong></summary>

```powershell
.\Setup-Servus.cmd
.\Start-Servus.cmd
```

For CPU-only setup, use `Setup-Servus.cmd -CpuOnly`. After setup, **Start
Servus.vbs** opens the app without a terminal. **Stop-Servus.cmd** stops the
local server.

</details>

<details>
<summary><strong>Linux</strong></summary>

```sh
bash Setup-Servus.sh
bash Start-Servus.sh
```

For CPU-only setup, use `bash Setup-Servus.sh --cpu`. Ubuntu/Debian-compatible
x64 systems are the supported package targets; other distributions may need
extra system packages.

</details>

The source app opens at `http://127.0.0.1:7865`. Closing the browser tab leaves
the server running. Source checkouts and installed desktop apps use separate
data folders; use backup/restore to transfer work.
[Build installers](docs/desktop.md#build-from-source) ·
[Contributing](CONTRIBUTING.md).

## Architecture

React pages, HTTP routes, assistant tools and MCP adapters share feature
services. Downloads have their own queue, inference runs in a supervised
process, and models live in a shared library outside project folders.

<details>
<summary><strong>View the application architecture</strong></summary>

```mermaid
flowchart TD
    UI["React feature pages"] --> HTTP["Thin HTTP routes"]
    AI["Local assistant"] --> Tools["Tool adapters and permissions"]
    MCP["Incoming MCP"] --> Tools

    HTTP --> Services["Feature application services"]
    Tools --> Services
    Workflows["Automation orchestrator"] --> Services

    Services --> Rules["Shared business policies"]
    Services --> Persistence["Repositories and durable transactions"]
    Services --> Jobs["Job scheduler"]

    Jobs --> Downloads["Download service"]
    Jobs --> Worker["Separate inference process"]

    Persistence --> DB["SQLite catalogue"]
    Persistence --> Files["Project files and metadata"]
    Downloads --> Models["Shared model library"]
    Worker --> Models
```

</details>

[Source ownership and dependency rules](docs/architecture.md) ·
[Recovery boundaries](docs/everyday-architecture.md) ·
[Benchmark methodology](docs/benchmark-methodology.md)

## Contributing and license

Bug reports, documentation improvements and code contributions are welcome.
Start with [Contributing](CONTRIBUTING.md) for setup, checks and the
public-source boundary.

Servus application code is **[MIT licensed](LICENSE)**. Dependencies, model
weights, GPU drivers and external services retain their own licenses or terms.
See [open-source and licensing notes](docs/open-source.md).

<p align="center"><sub>Servus is Latin for “servant.” A tool that works for you.</sub></p>
