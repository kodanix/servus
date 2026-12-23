# Frequently asked questions

[All guides](README.md) · [Home](../README.md)

Quick answers for people who are new to Servus and to running AI on their own
computer. New here? Start with [Getting started](getting-started.md).

## About Servus

### What is Servus?

Servus is a free, open-source desktop app for Windows and Linux that runs AI
models on your own computer. You can chat, write, translate, summarize, ask
questions about your documents and create images, without an account or a
subscription.

### Is Servus really free?

Yes. Servus is open source under the MIT license. There is no subscription, no
paid tier and no usage limit. The AI models offered in the app are free
downloads from their makers.

### Do I need an account or an API key?

No. You install the app, download a model and start chatting. You can connect an
online AI service with your own key, but you do not have to.

### Is Servus like ChatGPT?

It feels similar: you type a question and get an answer. The difference is where
the AI runs. Online assistants run in a company's data centre. Servus runs a
model on your own computer, so it works offline and your chats stay with you.
Models that fit on a home computer are smaller than the largest online ones, so
expect good help with everyday writing and questions rather than expert-level
answers on everything.

### Which computers does it work on?

Windows 10 and 11, and Linux (Ubuntu 24.04, Debian and similar), on 64-bit
Intel or AMD processors. There is no macOS version.

## Privacy and internet

### Does my data leave my computer?

Not when you chat with a model that runs on your computer. Your chats, documents
and projects are saved in a folder on your own disk, and Servus has no analytics
or tracking.

Three things do use the internet, and only when you ask for them:

- downloading a model or an app update;
- asking for something that needs the web, such as the weather, a search or a
  web page;
- connecting an online AI service under **Models → Cloud AI**, which sends
  those chats to that service.

### Does it work without internet?

Yes. After a model is downloaded, chat works fully offline. You need internet
only to download models and updates, or for web search.

### Where are my chats and files stored?

In the Servus data folder on your computer. Open **Settings → Updates →
Open data folder** to see it. See [Where files live](workspace-files.md) and
[Backup and recovery](operations.md).

## Models

### What is a model, and which one should I choose?

A model is the file that writes the answers. Servus suggests one for your
computer the first time you open it. To change it, open **Models**, where each model is rated for your computer. See
[Choosing a model](choosing-a-model.md).

### Do I need a powerful computer or a graphics card?

No. 8 GB of memory is enough for the smaller models, and 16 GB is comfortable.
A graphics card is not required. An NVIDIA graphics card on Windows makes
replies much faster.

### How big are the downloads?

The first model is between 0.6 GB and 2.3 GB depending on your computer. Other
models in the list range up to about 8 GB. The size is shown before you
download.

### Why are replies slow?

The model is probably large for your computer. Open **Models → Chat** and
pick one marked **Runs well on this computer**. The first reply after opening
Servus is also slower, because the model has to be loaded into memory.

### Can I use other models from Hugging Face?

Yes. Open **Models → Use my own model** and paste the model's
name or link. Models in GGUF format work best. See
[Choosing a model](choosing-a-model.md#using-a-model-that-is-not-in-the-list).

### Can the AI be wrong?

Yes. Every AI model sometimes states things that are untrue with great
confidence. Check facts, numbers, names, medical, legal and financial
information before relying on them.

### Can I remove a model to free disk space?

Yes. Open **Models → Chat**, find the model under **On this computer**
and press **Remove**. Servus shows how much disk space will be freed and asks
you to confirm.

- A model you downloaded in Servus is deleted from your computer. You can
  download it again at any time from the list on the same page.
- A model you added from your own file (**Local file or folder**) is only taken
  off the list. Your file stays where you keep it and no space is freed.
- Your chats are kept. Chats that used the removed model continue with another
  model you have; if it was your only model, add one to continue them.
- A model cannot be removed while it is downloading or writing a reply. Wait
  for it to finish, or stop it, and try again.

To see what else uses space, open **More → Performance → Storage**, which shows how much space each kind of
file uses. See [Storage](insights.md#storage).

## Installing and updating

### Windows says "Windows protected your PC". Is the download safe?

Windows shows this for apps without a paid code-signing certificate, which
Servus does not have yet. Download only from the
[official releases page](https://github.com/kodanix/Servus/releases), click
**More info**, then **Run anyway**. Each release includes `SHA256SUMS.txt` so
the file can be verified.

### How do I update Servus?

Installed versions check for updates and offer to install them. You can also
look in **Settings → Updates**. See
[Installation and updates](desktop.md#updates-and-installed-versions).

### How do I uninstall it? Will I lose my chats?

Uninstall Servus like any other app. Your chats, projects and models are kept,
so a later reinstall finds them again. To erase everything, delete the data
folder as well. See [Storage and uninstall](desktop.md#storage-and-uninstall).

## Using Servus

### Can it make Excel, Word or PDF files?

Yes. Ask for it in a chat, for example "make an Excel table of my budget". The
finished file appears in the answer and under **Files**. See [Files](files.md).

### Can it read my PDF, Word or Excel files?

Yes. Drop them into the chat and ask. See [Files](files.md). For many documents
about one topic, use a project: answers then point to the parts of the document
they came from. See [Documents](documents.md).

### Can it search the internet?

Yes, every chat can. Just ask. See
[Assistant](assistant.md) and [Web tools](web-tools.md).

### Can it make pictures?

Yes. Ask in a chat, for example "draw a cat in space", or open **Create →
Pictures** for all settings. The first time, Servus downloads a picture model.
Pictures need a good graphics card to be quick. See
[Projects and templates](projects.md).

### Can I talk instead of typing?

Yes. Set it up in **Settings → Voice**, then use the microphone button in
the message box. Speech is processed on your computer. See
[Voice dictation](dictation.md).

### Can it read to me, or write down a recording?

Yes. Press the speaker under an answer, or open **Models → Voice** to turn any
text into an MP3 file. Add a recording to a chat to get its text. See
[Voice](voice.md).

### Which languages does the app speak?

The app's menus are available in English, Hungarian, Spanish, French,
Portuguese, Chinese, Hindi, Arabic, Bengali, Russian and Urdu. Change it in
**Settings → General**. Many models can also answer in other languages; just
write to them in yours.

### Where are Tasks, Automations, Train and Add-ons?

Press **More** in the menu. Tools for programmers, such as code workspaces and
agents, appear after you switch on **Settings → General → Show expert options**.

### Can I use ChatGPT, Claude or another online model?

Yes, with your own API key from that service. Open **Models → Cloud AI**, choose
the service and paste the key. The key stays in your computer's password store.
The service charges you for what you use, and it receives what you write in those
chats. See [Cloud AI](providers-workspaces.md).

## Help

### Something is not working. What should I do?

Look for your symptom in [Troubleshooting](troubleshooting.md). If that does not
help, [open an issue](https://github.com/kodanix/Servus/issues/new/choose) and
describe what you did and what you saw.

### Can I help improve Servus?

Yes, and you do not need to be a programmer. Bug reports, ideas, translations
and documentation fixes are all welcome. See
[Contributing](../CONTRIBUTING.md).
