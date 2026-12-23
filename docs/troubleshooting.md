# Troubleshooting

[All guides](README.md) · [Home](../README.md)

Start with the symptom below. Completed work stays saved when a task fails;
check its result before retrying an action that creates files or uses a paid
API.

| What you see                        | What to try first                                                                                                                                                                                                                                                                 | Details                                                                                                         |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| No model is available               | Open **Models → Chat** and press **Download** on a model marked "Runs well on this computer", or import a compatible model                                                                                                                                                        | [Choosing a model](choosing-a-model.md)                                                                         |
| A model cannot be imported          | Check the architecture and format. For a GGUF repository, choose one supported quantized file; Transformers imports need configuration and tokenizer files too                                                                                                                    | [GGUF](gguf.md) · [Chat compatibility](text.md#model-compatibility)                                             |
| A reply takes a long time           | Switch to a model marked "Runs well on this computer" under **Models → Chat**. Otherwise inspect the task's prompt-processing progress and the sidebar resource meters. A cold model load or a large CPU/GPU split can take time; try a smaller model or a measured Speed profile | [Slow GGUF replies](text.md#slow-or-stalled-gguf-replies) · [Performance](performance-localization.md)          |
| The model uses CPU                  | Check runner/platform support and GPU availability before increasing resource usage. The bundled Linux GGUF runner currently uses CPU                                                                                                                                             | [Runner compatibility](gguf.md#runtime-and-compatibility) · [Desktop requirements](desktop.md#install-and-chat) |
| The context is full                 | Keep automatic compaction enabled, shorten a very large current message, or start another chat. A larger context must still fit the model and hardware                                                                                                                            | [Context and memory](automatic-context.md)                                                                      |
| The agent reached its step limit    | Review completed results, then adjust **Chat settings → Tools & workspace → Run limits** for the next request                                                                                                                                                                     | [Run limits](assistant.md#run-limits)                                                                           |
| Chat cannot search or act           | Choose a model from **Models → Chat**; some imported or cloud models can only talk. Look at **Add-ons → What Servus can do**; external MCP tools also need an enabled connection and the relevant permissions                                                                     | [Assistant](assistant.md) · [Add-ons](extensions.md)                                                            |
| Web search returns no results       | Try a clearer query or supply a direct URL. Search providers may rate-limit requests; a failed search is not evidence that the page or topic does not exist                                                                                                                       | [Web tools](web-tools.md)                                                                                       |
| The microphone is missing or silent | Set it up in **Settings → Voice**, choose the intended input and check your browser/OS microphone permission                                                                                                                                                                      | [Dictation](dictation.md)                                                                                       |
| A speech project asks for setup     | Speech templates organize files; they do not include a built-in project transcription or speech-generation runner                                                                                                                                                                 | [Project templates](projects.md#start-with-a-template)                                                          |
| A schedule did not run              | Keep Servus open and check that the schedule is enabled. Imported schedules start disabled, and Servus does not wake a sleeping computer                                                                                                                                          | [Tasks](tasks.md#schedules)                                                                                     |
| Disk space is running low           | Open **More → Performance → Storage**, then use the backup or checked model-library move tools                                                                                                                                                                                    | [Storage](insights.md#storage) · [Maintenance](operations.md)                                                   |

## Antivirus, office and school networks

Some antivirus programs and networks check secure connections with their own
certificate. Servus trusts the certificates your computer trusts, so searches and
downloads work there too. If they still fail, allow Servus in the antivirus
program, or ask the person who runs the network.

A download that loses its connection tries again by itself and continues where it
stopped. If it gives up, start the same download again: what is already there is
kept. When the disk is too full, the message says how much space to free.

## Stop a stuck task

Use the task's stop control first. If the local model worker has stopped making
progress, **Reset worker** can terminate it. **Unload now** releases an idle
model. The next request can load it again; failed work is not automatically
replayed. See [recovery controls](operations.md).

## Find logs without sharing personal data

Use **Settings → Updates → Open data folder** in the desktop app, then
inspect its `logs/` and `data/server.log` locations. The desktop startup error
screen also offers **Show the log files**. For a source checkout, logs are under `data/`.
Read the relevant error locally and include only the useful excerpt in a bug
report.

Include the Servus version, operating system, model repository/filename,
selected configuration and steps to reproduce. Remove usernames, personal paths,
prompts, document excerpts, API keys and tokens. Do not attach your entire
database, project folder or workspace backup.

Before reinstalling, read
[storage and uninstall](desktop.md#storage-and-uninstall). Ordinary uninstall
preserves personal data; reinstalling is not a reset of your conversations or
model settings.
