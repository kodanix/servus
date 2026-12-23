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

**First start:** press **Download and start**. Servus picks a free AI model that suits your
computer, downloads it once (about 0.6–2.5 GB) and checks that it works. After that, chat works
without internet.

Installed versions update themselves; your chats, projects and models are kept.

Not on Windows or Linux? Servus currently supports only these two systems.

## What is new in @VERSION

**Servus makes things now.**

- **Excel, Word, PDF and PowerPoint.** Ask "make an Excel table of my budget" and the finished
  file appears in the chat, with real totals and charts. Drop your own files into the chat to ask
  about them or change them. The new **Files** page keeps everything.
- **Weather, exact calculation, pictures and memory** are built in: "what is the weather in
  Vienna", "17.5% of 2340", "draw a cat in space", "remember that I like short answers".
- **It really does it.** You see each step while Servus works. If a model only says that it did
  something, Servus sends it back to work.

**A new look on every page.**

- One clear menu with names instead of icons, tiles for what you want to make, and far less text.
- A small animated opening screen, and one bar at the top instead of three: the Windows title and
  the menu line are gone.
- Two rings in the menu always show how much Servus uses and how busy the whole computer is.
- Rarely needed options are folded away. Everything works in the dark and the light theme and in
  small windows.

**Your own AI account, if you want.** Open **Models → Cloud AI**, choose OpenAI, Anthropic,
Google, OpenRouter, Groq, Mistral or DeepSeek, and paste your key. Ollama and LM Studio on your
computer work without one.

**Fixed.**

- Picture models could never be set up on a fresh install. "Draw a cat in space" now downloads what
  it needs and paints, with nothing else to do.
- Model downloads survive a lost or very slow connection: they continue where they stopped and show
  how much is done. If the disk is too full, Servus says how much to free.
- Asking for a model downloads that model, or says that there is none. It no longer picks an
  unrelated one. Asking for Whisper sets up voice typing.
- On Linux the chat engine could stay behind after Servus was closed by force and keep several
  gigabytes of memory.
- Web search, page reading, weather and downloads failed on computers where an antivirus program
  or an office network checks secure connections. Servus now trusts what your computer trusts.
- Small models took several gigabytes of memory more than they needed.
- Training could not be started in the installed app.
- The window flashed white while Servus opened.

Good to know:

- Small models make mistakes. Look at the numbers before you send a file to someone.
- Bigger models follow long requests more reliably. Without a graphics card each step takes a
  while.
- Training a style needs an NVIDIA graphics card.
