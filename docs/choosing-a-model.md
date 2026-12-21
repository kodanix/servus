# Choosing an AI model

[All guides](README.md) · [Home](../README.md)

An **AI model** is the file that does the thinking. Bigger models usually give
better answers, but they need more memory and reply more slowly. This page helps
you pick one that suits your computer. No technical knowledge is needed.

**Short answer:** keep the model Servus recommends on first start. It is chosen
for your computer. Come back here when you want better answers or faster
replies.

## The models Servus offers

Open **Models → Chat models**. Every model in this list is free, needs no
account and has been tested with Servus. Each one downloads with a single
click. The models marked **No content filter** come first, because one of them
is what Servus suggests and installs on first start (see below). The others come
directly from the company that made them.

![The Servus Models page listing two installed chat models and free models to download, each rated for this computer.](assets/chat-models.png)

| Model                 | Made by   | Download | Good for                                       | Memory (RAM) we suggest      |
| --------------------- | --------- | -------- | ---------------------------------------------- | ---------------------------- |
| **Qwen3 0.6B**        | Alibaba   | 0.6 GB   | Short questions on old or small computers      | 4 GB                         |
| **Qwen3 1.7B**        | Alibaba   | 1.7 GB   | Everyday writing, summaries and questions      | 8 GB                         |
| **Granite 4.0 Micro** | IBM       | 2.0 GB   | Work documents, summaries, step-by-step tasks  | 8 GB (slow) · 32 GB or a GPU |
| **Qwen3 4B**          | Alibaba   | 2.3 GB   | Better answers and reasoning                   | 8 GB (slow) · 32 GB or a GPU |
| **Qwen3 8B**          | Alibaba   | 4.7 GB   | Longer, harder questions                       | 16 GB (slow) · 8 GB GPU      |
| **Phi-4**             | Microsoft | 7.9 GB   | Difficult questions where quality matters most | 16 GB (slow) · 12 GB GPU     |

Qwen3 and Granite are published under the Apache 2.0 license and Phi-4 under the
MIT license. Both allow personal and commercial use.

### Models without a content filter

Four entries are marked **No content filter**: **Qwen3 0.6B**, **1.7B**, **4B**
and **8B Unfiltered**. They are community versions of Alibaba's Qwen3, made by
mlabonne and packaged by bartowski, changed so the model no longer refuses
requests (often called "abliterated" or "uncensored"). Each needs the same
computer as the ordinary Qwen3 of the same size.

**First start installs one of these**, in the size that suits your computer,
and the list marks it **Best for your computer**. The welcome screen says so
before anything is downloaded. Keep in mind:

- answers can be blunt, wrong or unsuitable for children;
- the model still makes mistakes, and a missing filter does not make it smarter;
- you are responsible for what you ask for and what you do with the answer.

Prefer a model that declines harmful requests? Download the ordinary **Qwen3**,
**Granite** or **Phi-4** from the same list, choose it in your chat, and remove
the unfiltered one under **Models → Chat models**.

## What the coloured labels mean

Servus checks your computer's memory and rates every model for you:

| Label in the app                         | What it means                                                              |
| ---------------------------------------- | -------------------------------------------------------------------------- |
| **Best for your computer**               | The model Servus would choose for you.                                     |
| **Runs well on this computer**           | Replies arrive at a comfortable speed.                                     |
| **Works here, but replies will be slow** | It fits in memory, but expect to wait. Fine when quality matters more.     |
| **Too large for this computer**          | It needs more memory than you have. It may fail to start or freeze the PC. |

As a rough guide from our own test on an ordinary 4-core computer with 16 GB of
memory and no graphics card: Qwen3 1.7B wrote a short invitation in about 25
seconds, while Qwen3 4B produced roughly two words per second.

## Do I need a graphics card?

No. Every model in the list can run on the normal processor (CPU).

A graphics card (GPU) makes replies much faster. Today Servus uses a graphics
card for chat on **Windows with an NVIDIA card**. On Linux, chat models run on
the processor, so choose a model marked **Runs well on this computer**.

## Simple rules of thumb

- **Replies feel slow?** Switch to a smaller model.
- **Answers are too simple or wrong?** Try the next bigger model.
- **Laptop gets hot or everything else slows down?** Open **Settings → System
  usage** and choose **Low**, or use a smaller model.
- **Short on disk space?** Models are the largest files Servus stores. Check
  the download size before adding one, and remove models you no longer use.

You can keep several models and switch between them at any time with the small
menu under the message box in **Chat**.

## Removing a model

Open **Models → Chat models** and press **Remove** next to a model under **On
this computer**. Servus tells you how much disk space you get back before
anything is deleted. A removed model appears again under **Free models you can
add**, so you can download it later if you change your mind.

Your chats are never deleted with a model. Chats that used it switch to another
model you have. A model you added from your own file is only taken off the
list; Servus does not delete files it did not download.

## Using a model that is not in the list

Thousands of free models are shared on [Hugging Face](https://huggingface.co/).
Servus can use many of them:

1. Open **Models → Chat models** and press **Add another model**.
2. Paste the model's name or link, for example `Qwen/Qwen3-4B-GGUF`, and press
   **Inspect model**.
3. Pick one file. If you are unsure, a file with `Q4_K_M` in its name is a
   sensible balance of size and quality.
4. Press **Import text model**.

Not every model works. Look for models in **GGUF** format; the
[GGUF guide](gguf.md) explains the details. If you already have a `.gguf` file,
use **Local file or folder** in the same window.

## Using an online AI service instead

If you have an account with a hosted AI provider, you can connect it under
**Models → Providers** and choose it in Chat like any other model. Your messages
in those chats are then sent to that provider. See
[API providers](providers-workspaces.md).

## Image models

Servus can also create pictures with Stable Diffusion and FLUX.1 models. These
are added under **Models → Image models** and generally need a capable graphics
card. See [Projects and templates](projects.md).

## Related guides

- [Getting started](getting-started.md)
- [Frequently asked questions](faq.md)
- [Glossary](glossary.md)
- [Memory and context](automatic-context.md) · [System usage](resource-usage.md)
