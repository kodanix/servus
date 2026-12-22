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
- [6. Let the assistant do more](#6-let-the-assistant-do-more)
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

![Servus welcome screen recommending the Qwen3 1.7B model with a "Download and set up" button, a smaller alternative and an option to bring your own model.](assets/first-run.png)

1. Press **Download and set up**.
2. Wait while Servus downloads the model, installs the chat engine and checks
   that the model really answers. On a normal home connection this takes a few
   minutes.
3. Press **Start chatting**.

![Servus showing download progress for the first AI model during setup.](assets/setup-progress.png)

On a slow connection or an older computer, pick the smaller model offered on the
same screen. You can add a better one later.

## 3. Ask your first question

Type what you want in the box at the bottom and press **Enter**.

![A Servus chat: the user asks for a week of vegetarian dinners and the Qwen3 1.7B model answers with a table. Earlier conversations are listed on the left.](assets/first-chat.png)

A few tips:

- Write the way you would ask a helpful person. Say what you want and who it is
  for: _"Write a polite email asking my landlord to fix the heating."_
- If the answer is not right, just reply: _"Shorter, please"_ or _"Make it more
  formal"_.
- Use **New chat** for a new topic. Each chat is separate and saved
  automatically.
- AI models can be wrong. Check important facts, numbers and names.

## 4. Things to try

**In Chat**

- _"Explain what a mortgage is in simple words."_
- _"Turn these notes into a to-do list: …"_
- _"Translate this into Spanish: …"_
- _"Give me five name ideas for a bakery."_

**In Tasks** you can pick a ready-made helper such as _Write something_,
_Translate or polish_ or _Ask my documents_, fill in a short form and reuse it
whenever you need it. See [Everyday examples](everyday.md) and
[Saved tasks](tasks.md).

![The Servus Tasks page with ready-made templates such as Write something, Translate or polish and Ask my documents, and saved tasks below.](assets/tasks.png)

For example, the _Notes to actions_ helper turns rough notes into a summary,
decisions and a to-do list:

![A Servus task where pasted garden party notes become a summary, decisions and an action list.](assets/task-result.png)

**With your own files** you can add a PDF, Word document or spreadsheet and ask
questions about it. See [Documents](documents.md).

![The Documents tab of a Servus project listing two kitchen quotes and a budget spreadsheet.](assets/project-documents.png)

## 5. Add or switch models

Open **Models** in the menu. The **Chat models** tab shows the models on your
computer and a short list of free models you can add with one click.

![The Servus Models page listing two installed chat models and free models to download, each rated for this computer.](assets/chat-models.png)

Each model is rated for your computer:

- **Runs well on this computer** – a good choice.
- **Works here, but replies will be slow** – better answers, more waiting.
- **Too large for this computer** – it needs more memory than you have.

Press **Download**, wait for the bar to finish, and the model appears under
**On this computer**. To use it, press **Chat**, or choose it in the small menu
under the message box. Not sure which one to take? Read
[Choosing a model](choosing-a-model.md).

## 6. Let the assistant do more

The model can do more than write text: it can **search the web**, read a web
page, download a model, and set up your projects and tasks inside Servus. Just
ask, for example *"set up an image project where I just type a prompt"*.

The **Assistant** switch at the top of a chat is **on** in every new chat. While
it is on, the model can go online to do what you ask. Turn it off when a chat
should only talk. A folder on your computer is used only after you allow it, and
anything that permanently deletes something still asks you first. See
[Assistant](assistant.md).

## 7. Make it yours

Open **Settings** at the bottom of the menu to change the language (eleven are
included), switch between dark and light, or enable the microphone so you can
speak instead of type.

![Servus settings with language, appearance, the Show advanced features switch, system usage and microphone options.](assets/settings.png)

The menu starts with the four things most people use: **Chat**, **Projects**,
**Tasks** and **Models**. Tick **Show advanced features** to add image-model
training, visual automation and extensions.

## Where to go next

| I want to…                            | Read                                    |
| ------------------------------------- | --------------------------------------- |
| Pick a better model for my computer   | [Choosing a model](choosing-a-model.md) |
| Get quick answers to common questions | [Frequently asked questions](faq.md)    |
| Understand a word I do not know       | [Glossary](glossary.md)                 |
| Fix a problem                         | [Troubleshooting](troubleshooting.md)   |
| Ask questions about my documents      | [Documents](documents.md)               |
| Make images                           | [Projects and templates](projects.md)   |
| Find or back up my chats and files    | [Where files live](workspace-files.md)  |
| Update or uninstall Servus            | [Installation and updates](desktop.md)  |
