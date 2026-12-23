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

**Updates no longer take Servus away.**

- An update is now prepared while you keep working. The restart only takes a few seconds.
- Until the last moment your installed version stays complete. If the computer turns off in the
  middle of an update, Servus still opens.
- **This one time** the update is still the older kind: Servus closes, a small window says that it
  is updating, and it opens by itself after one to three minutes.

**Ask for a project, get a project.**

- "Make a project that is a text to image generator" now really makes one, in any language: it
  finds an image model, downloads it, creates the project and shows **Open project**. All that is
  left is to write what you want to see. Before, this could end in a PowerPoint file.
- Name a look or a model, such as "realistic photos", and Servus searches Hugging Face for it. Ask
  for "a watercolor LoRA" and it finds and adds one.

**Deleting a chat cleans up.**

- The files and pictures made in a chat are deleted with it. Untick the box to keep them.
- **Files** offers to delete what earlier deleted chats left behind.

**Fixed.**

- When Servus was closed by force, parts of it could stay behind and keep memory busy.

Good to know:

- Small models make mistakes. Look at the numbers before you send a file to someone.
- Bigger models follow long requests more reliably. Without a graphics card each step takes a
  while.
- Training a style needs an NVIDIA graphics card.
