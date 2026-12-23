# Getting started with Servus

[All guides](README.md) · [Home](../README.md)

Servus is a free, open-source app that runs AI on your own computer. This guide
takes you from download to your first answer in about ten minutes. You do not
need an account, a subscription, a graphics card or any technical knowledge.

**What you need**

- A computer with **Windows 10 or 11**, or **Linux** (Ubuntu 24.04, Debian or
  similar), 64-bit.
- **8 GB of memory (RAM)** or more. 16 GB gives better answers.
- About **5 GB of free disk space** for the app and a first AI model.
- Internet for the first download. After that, chat works offline.

<details>
<summary>On this page</summary>

- [1. Install Servus](#1-install-servus)
- [2. Download your first AI model](#2-download-your-first-ai-model)
- [3. Ask your first question](#3-ask-your-first-question)
- [4. Things to try](#4-things-to-try)
- [5. Add or switch models](#5-add-or-switch-models)
- [6. What Servus may do by itself](#6-what-servus-may-do-by-itself)
- [7. Make it yours](#7-make-it-yours)
- [Where to go next](#where-to-go-next)

</details>

## 1. Install Servus

1. Open the [Servus downloads page](https://github.com/kodanix/Servus/releases/latest).
2. Download the file for your computer:

   | Your computer             | File to download              | How to open it                                      |
   | ------------------------- | ----------------------------- | --------------------------------------------------- |
   | Windows                   | `Servus-…-win-x64.exe`        | Double-click it and follow the installer            |
   | Ubuntu, Debian, Mint      | `Servus-…-linux-x64.deb`      | Double-click it to open your software installer     |
   | Other Linux distributions | `Servus-…-linux-x64.AppImage` | Right-click → Properties → allow running, then open |

3. Open **Servus** from the Start menu (Windows) or your app launcher (Linux).

> [!NOTE]
> Windows may show **"Windows protected your PC"** because Servus does not have
> a paid code-signing certificate yet. Click **More info**, then **Run anyway**.
> Every release lists a `SHA256SUMS.txt` file if you want to verify the
> download.

If the downloads page has no file for your computer yet, you can
[run Servus from source](../README.md#run-from-source).

## 2. Download your first AI model

An **AI model** is the "brain" that writes the answers. It is one large file
that Servus downloads once and keeps on your computer.

The first time you open Servus it looks at your computer and suggests a model
that will run well on it.

![The first start of Servus: "Best for this computer" and "Small and quick", with a "Download and start" button.](assets/first-run.png)

1. Press **Download and start**.
2. Wait while Servus downloads the model, installs the chat engine and checks
   that the model really answers. On a normal home connection this takes a few
   minutes.
3. Press **Start chatting**.

![Servus showing download progress for the first AI model during setup.](assets/setup-progress.png)

On a slow connection or an older computer, pick the smaller model offered on the
same screen. You can add a better one later.

## 3. Ask your first question

Type what you want in the box at the bottom and press **Enter**.

![A Servus chat: the user asks for an Excel table of a monthly budget, and the finished file appears in the answer.](assets/first-chat.png)

A few tips:

- Write the way you would ask a helpful person. Say what you want and who it is
  for: _"Write a polite email asking my landlord to fix the heating."_
- Servus shows what it is doing, such as searching the web or making a table.
  Press a finished step to look inside.
- If the answer is not right, just reply: _"Shorter, please"_ or _"Make it more
  formal"_.
- Use **New chat** for a new topic. Each chat is saved automatically.
- AI models can be wrong. Check important facts, numbers and names.

## 4. Things to try

**Get a file**

- _"Make an Excel table of my monthly budget: rent 900, food 350, fun 120. Add a
  total."_
- _"Write a letter to my landlord about a broken heater, as a Word document."_
- _"Make a presentation about healthy breakfast with 5 slides."_

The file appears in the answer. Press it to look at it, open it in Excel or
Word, or find it later under **Files**. See [Files](files.md).

**Ask about your own files.** Drop a PDF, Word, Excel or CSV file into the chat
and ask, for example, _"What is the total for March?"_

**Look something up**

- _"What is the weather in Vienna today?"_
- _"Search the web: what is the latest version of Python?"_

**Make a picture.** _"Draw a cat in space."_ The first time, Servus downloads a
picture model. Pictures are much faster with a graphics card.

**Let Servus remember.** _"Remember that I like short answers."_ See and delete
what it remembers in **Settings → Memory**.

The **Create** page offers the same things as tiles:

![The Create page with tiles for pictures, an Excel table, a document, a presentation, your own picture style and automations.](assets/create.png)

**Do it again next week.** Under **More → Tasks** you find ready-made helpers
such as _Write something_ or _Notes to actions_. Fill in a short form once and
reuse it. See [Everyday examples](everyday.md) and [Saved tasks](tasks.md).

![A Servus task where pasted garden party notes become a summary, decisions and an action list.](assets/task-result.png)

## 5. Add or switch models

Open **Models** in the menu. It shows the models on your computer and a short
list of free models you can add with one click.

![The Servus Models page listing two installed chat models and free models to download, each rated for this computer.](assets/chat-models.png)

Each model is rated for your computer:

- **Runs well on this computer** – a good choice.
- **Works here, but replies will be slow** – better answers, more waiting.
- **Too large for this computer** – it needs more memory than you have.

Press **Download**, wait for the bar to finish, and the model appears under
**On this computer**. To use it, press **Chat**, or choose it in the small menu
under the message box. Not sure which one to take? Read
[Choosing a model](choosing-a-model.md).

## 6. What Servus may do by itself

Every chat can use the tools in Servus: search the web, read a page, make files
and pictures, download a model, set up projects and automations. You only ask.

Some things always need your OK:

- A folder on your computer is used only after you allow that folder.
- Anything that deletes something for good asks you first.

See [Assistant](assistant.md).

**Use a cloud model instead.** If you have an API key from OpenAI, Anthropic,
Google, OpenRouter or a similar service, open **Models → Cloud AI**, choose the
service and paste the key. What you write in those chats is sent to that
company, and it may charge you. See [Cloud AI](providers-workspaces.md).

## 7. Make it yours

Press the gear at the bottom of the menu to change the language (eleven are
included), switch between dark and light, set up the microphone, or choose how
much of your computer Servus may use.

![Servus settings with language, appearance and the switch for expert options.](assets/settings.png)

## Where to go next

| I want to…                            | Read                                    |
| ------------------------------------- | --------------------------------------- |
| Pick a better model for my computer   | [Choosing a model](choosing-a-model.md) |
| Get quick answers to common questions | [Frequently asked questions](faq.md)    |
| Understand a word I do not know       | [Glossary](glossary.md)                 |
| Fix a problem                         | [Troubleshooting](troubleshooting.md)   |
| Ask questions about my documents      | [Documents](documents.md)               |
| Make Excel, Word or PDF files         | [Files](files.md)                       |
| Make images                           | [Projects and templates](projects.md)   |
| Find or back up my chats and files    | [Where files live](workspace-files.md)  |
| Update or uninstall Servus            | [Installation and updates](desktop.md)  |
