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

- **Every chat is an agent.** The Assistant on/off switch is gone. Every chat can search the web,
  download models and use Servus, including chats made in earlier versions.
- **Finds and downloads models by itself.** Ask "find a small coding model and download it". The
  agent searches Hugging Face by keywords, keeps to models your computer can run, picks the right
  file and downloads it, without asking you which one.
- **A sharper agent.** Its instructions are a third of their old length, so local models answer
  faster and follow them better: act first, no placeholders, no needless questions, search when
  unsure, and answer from knowledge (saying so) when a web search is unavailable.
- **Only models without a content filter**, in five sizes up to Qwen3 14B. With a graphics card of
  8 GB or more Servus now suggests the larger, noticeably smarter models.
- **A lighter look.** Navigation is a slim icon rail, and decorative labels and explanations were
  removed across the app.
- **Updates without an installer.** An update downloads in the background. **Restart and update**
  closes Servus, updates it silently and opens it again; no installer window.

Good to know:

- This update itself still installs the old way one last time; silent updates start with the next
  one.
- Bigger models follow multi-step requests more reliably. On a computer without a graphics card the
  agent works, but each step takes a while.
- Any other compatible GGUF model can still be added with **Add another model**.
