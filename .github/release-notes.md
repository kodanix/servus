## Download Servus @VERSION

Pick the file for your computer, open it, and follow the steps. No account, terminal or
programming knowledge is needed.

| Your computer | Download this file | Then |
| --- | --- | --- |
| **Windows 10 or 11** | `Servus-@VERSION-win-x64.exe` | Open it and follow the installer. |
| **Ubuntu / Debian Linux** | `Servus-@VERSION-linux-x64.deb` | Open it with your software installer. |
| **Other Linux** | `Servus-@VERSION-linux-x64.AppImage` | Right-click → Properties → allow running as a program, then open it. |

**Windows shows "Windows protected your PC"?** Servus is free, open-source and not yet
code-signed, so Windows does not recognize the publisher. Click **More info**, then
**Run anyway**. You can compare the file against `SHA256SUMS.txt` on this page.

**First start:** choose **Download and set up**. Servus picks a free AI model that suits your
computer, downloads it once (about 0.6–2.5 GB) and checks that it works. After that, chat works
without internet.

Installed versions update themselves; your chats, projects and models are kept.

Not on Windows or Linux? Servus currently supports only these two systems.

## What is new in @VERSION

- **One request, ready to prompt.** Ask in chat for an image project, for example "I want a text to
  image project for anime characters where I just type a prompt". The assistant picks a tested
  image model for your computer, downloads it, creates the project and selects the model. Then you
  only type a prompt and press **Generate**. Name a LoRA by its Hugging Face link and it is added.
- **Assistant is on in new chats.** The model can search the web and use the app straight away.
  Turn the **Assistant** switch off in any chat that should only talk. Folders on your computer
  still need your permission, and nothing is deleted without your confirmation.
- **Fewer questions, fewer dead ends.** The assistant now carries a request to the end with
  sensible defaults, always has its most used tools at hand in every language, recovers from a
  wrongly worded tool call instead of giving up, and no longer runs out of time while a model
  downloads.

Good to know:

- Image models are large (4 to 7 GB) and need a graphics card to be fast. On a computer without
  one, a picture can take many minutes.
- The model installed at first start has no content filter; its answers can be unsuitable for
  children. Filtered models are one click away under **Models → Chat models**.
- The smallest models are fast but make mistakes with numbers and reasoning. Check important
  facts, or download a larger model if your computer can run it.
- On Linux, chat runs on the processor. Graphics-card acceleration for chat is Windows only.
- The interface is translated into ten languages. Recent texts were machine-translated and have
  not yet been reviewed by native speakers.

---
