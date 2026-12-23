# Desktop installation and updates

[All guides](README.md) · [Home](../README.md)

Servus Desktop supports **Windows 10/11 x64** and **Ubuntu 24.04 /
Debian-compatible Linux x64**. The source remains MIT licensed. Models and
third-party runtimes keep their own licenses.

<details>
<summary>On this page</summary>

- [Install and chat](#install-and-chat)
- [Quick capture and local folders](#quick-capture-and-local-folders)
- [Updates and installed versions](#updates-and-installed-versions)
- [Storage and uninstall](#storage-and-uninstall)
- [Build from source](#build-from-source)
- [Maintainer release procedure](#maintainer-release-procedure)

</details>

## Install and chat

1. Open [Servus releases](https://github.com/kodanix/Servus/releases/latest).
2. Windows: download `Servus-VERSION-win-x64.exe`, open it and follow the
   installer. Linux: download `Servus-VERSION-linux-x64.deb` and open it in your
   software installer. Advanced users can use
   `sudo apt install ./Servus-VERSION-linux-x64.deb`.
3. Open **Servus** from the Start menu or app launcher.
4. Press **Download and start**. Servus picks a pinned Qwen3 model without a
   content filter that suits your memory, downloads the chat engine, and checks a
   real reply. You can take the smaller model, or skip this and use your own model
   or API key.
5. Press **Start chatting**.

Servus opens with a small window while it gets ready, then shows the main window.
If something goes wrong there, it offers **Try again** and **Show the log files**.
A failed download can be started again, and a running one can be cancelled.

The installer bundles Python, the interface, application dependencies, and the
browser used by agent tools. No Python, Node.js, terminal, Git, or API account
is required for local chat. Internet access is needed for the first model
download. GGUF chat does not need PyTorch; other inference features prepare a
pinned optional PyTorch runtime on first use. GPU drivers, Docker/Podman,
external accounts and API keys are still separate optional setup.

Windows builds currently have **no Authenticode certificate**. Windows may
identify them as an unknown publisher. Do not confuse signed update metadata
with OS publisher certification. A release must pass validation before
publication; a repository alone does not make downloads available.

Linux `.deb` is the recommended desktop installation. AppImage is a portable
alternative: mark it executable and run it as an ordinary user. It requires a
working Chromium sandbox/user namespaces and compatible system libraries; on
restricted systems use the `.deb`. Servus never disables Electron's sandbox to
make it start. Linux's bundled GGUF runner currently uses CPU; Transformers can
use NVIDIA through its optional runtime.

## Quick capture and local folders

**Settings → General** can enable a global shortcut to bring the existing
Servus window to Chat and focus its composer. It starts off; the suggested
shortcut is **Ctrl+Alt+Space**, with two alternatives if another app uses it.
Servus must already be running. Existing drafts remain intact, and quick capture
does not access the clipboard, start dictation, send a message, execute a model
or create a second window. Disable it to release the shortcut immediately.
Closing Servus also unregisters it.

The main process registers shortcuts only after Electron is ready. Failed
registration leaves a previously working shortcut intact and explains the
collision in Settings. Preferences are saved atomically alongside
automatic-update settings. Linux Wayland support depends on the desktop's global
shortcut portal and its consent; a requested binding is not a guarantee that the
desktop will deliver it. This implementation follows
[Electron's global shortcut API](https://www.electronjs.org/docs/latest/api/global-shortcut).

The desktop folder chooser uses an OS **Choose folder** dialog and returns only
the selected directory (or cancellation). It is exposed through the same
trusted-main-frame IPC boundary as update settings. Selecting a folder does not
execute anything or grant a website filesystem access. Browser users can still
enter supported local paths manually.

`node desktop/build/smoke_quick_capture.cjs artifacts/quick-capture-check`
validates native shortcut registration, trusted IPC, draft preservation/focus,
microphone isolation and unregistering in a disposable desktop profile. Its
callback dispatch is injected deliberately; it does not send OS-wide keystrokes
or access a microphone. Unit checks additionally cover collisions, malformed IPC
settings, storage failure rollback and preserving updater preferences. The
browser integration check covers closing Settings without its focus restoration
stealing the composer focus.

## Updates and installed versions

Open **Settings → Updates** for the installed version, **Check for
updates**, download progress and **Restart and update**. Automatic
checking/downloading is on by default and can be disabled. A downloaded update
installs silently, without an installer window: choose **Restart and update**
and Servus reopens on the new version, or simply close Servus while idle and the
next start is already updated.

On Windows the update is unpacked next to the installed version while you keep
working (`Servus.next` beside the program folder). The restart then only swaps the
two folders, which takes seconds, and removes the old one. The installed version
stays complete until that moment, so an interrupted update cannot break it. It
needs about 2 GB of free space for that time.

Active downloads, model runs, and automations prevent the update restart. Linux
package updates may ask for the OS administrator password.

Updates trust only `kodanix/Servus` release manifests signed by the public
Ed25519 key shipped in the app. Metadata identifies the platform, architecture,
version, filename, byte size and SHA-512 hash. Invalid signatures are rejected
before downloading an installer; the updater checks artifact hashes. Unsigned
`latest.yml` files are not the trust source. The app never accepts an update
feed supplied by a model or workflow.

The Windows installer recognizes the stable application identity, supports
reinstall/upgrade in place and refuses older versions. Linux `.deb` also refuses
a downgrade. Portable AppImages cannot replace one another automatically through
a package registry, so the app additionally refuses to open data written by a
newer Servus version.

Before a new desktop version opens the catalogue, Servus saves a SQLite snapshot
under `data/backups/before-VERSION-TIMESTAMP/`. This is a catalogue snapshot,
not a full project backup or automatic rollback. Use **Settings → Storage → Make a
backup** for complete user-managed backups.

## Storage and uninstall

| Item                                 | Windows                                | Linux                                                     |
| ------------------------------------ | -------------------------------------- | --------------------------------------------------------- |
| Personal root                        | `%LOCALAPPDATA%\Servus`                | `$XDG_DATA_HOME/servus`, normally `~/.local/share/servus` |
| Catalogue, models, optional runtimes | `data/` under personal root            | Same                                                      |
| Default projects                     | `Projects/` under personal root        | Same                                                      |
| Diagnostics                          | `logs/` and `data/server.log`          | Same                                                      |
| App preferences                      | `desktop/`, `desktop-preferences.json` | Same                                                      |

**Open data folder** reveals the actual location. Models can use the existing
checked library-move workflow. Existing source-clone data stays in the clone;
installing the desktop app does not silently relocate it. Transfer work with the
existing backup/restore tools.

Windows: **Settings → Apps → Installed apps → Servus → Uninstall**. Linux:
remove Servus in the software manager, or `sudo apt remove servus-desktop`. A
portable AppImage is removed by deleting that file. Ordinary uninstall **keeps
personal models, chats, projects and preferences** so reinstalling can recover
them. To erase personal data, back it up first, uninstall, then explicitly
delete the personal root and any externally located projects/models you no
longer want.

## Build from source

For the browser developer experience: Windows `Setup-Servus.cmd` then
`Start-Servus.cmd`; Linux `bash Setup-Servus.sh` then `bash Start-Servus.sh`.
Source setup requires uv and Node.js 22 or newer. `Setup-Servus.sh --cpu`
chooses CPU PyTorch. Optional browser tools may need Linux system packages; the
desktop `.deb` declares these dependencies.

Build installers **on the target OS** with Node.js and uv installed:

```sh
cd frontend
npm ci
npm run build
cd ../desktop
npm ci
npm run icons
cd ..
python desktop/build/prepare_runtime.py
cd desktop
npm test
npm run dist -- --win   # Windows
# npm run dist -- --linux   # Linux
```

Use Python 3.12+ to run the build script (`python3` on Linux). It fetches
standalone CPython **3.12.13**, installs the lockfile without PyTorch, copies
the app, bundles Chromium, and includes third-party metadata/licenses.
`--python-home` can reuse an existing standalone CPython of that exact version;
`--refresh-app` refreshes a prepared runtime after source changes. Runtime
preparation never modifies the developer's original interpreter. Build outputs
are in `desktop/out/`; generated runtimes and private keys are ignored by Git.

Linux build prerequisites on Ubuntu 24.04:
`libatomic1 libgtk-3-0t64 libnss3 libasound2t64 libgbm1 libxss1 libatk-bridge2.0-0t64 libxkbcommon0 libgl1 libgomp1 libssl3t64`.
Source npm dependencies and Python dependencies are pinned in lockfiles.
Standalone Python and browser distributions retain their licenses in the
runtime. `THIRD-PARTY.json` indexes installed Python packages and their
license-file locations.

## Maintainer release procedure

The checked-in `desktop/update-public-key.pem` is Servus's update identity. It
was replaced once, before the first public release (0.21.1), because the
original private key was lost; no installed app trusted the old one. **Do
not regenerate it for ordinary builds or updates.** The matching private key was
created locally in ignored `desktop/.release-keys/`; keep a secure offline
backup. Losing it means existing installations cannot trust new updates. Never
commit the private key; the only place it may be uploaded is the encrypted
GitHub Actions secret described in step 3.

1. Bump the version consistently in Python, frontend and desktop metadata;
   update release notes.
2. Run `scripts/check.ps1` or the cross-platform commands in
   [validation](validation.md), including the release-source check. Build both
   OS packages and test install/upgrade/uninstall against disposable profiles.
   Verify a real first chat. The native desktop smoke check stays offline;
   update-manifest behavior has separate deterministic tests.
   `smoke_upgrade.cjs PROFILE RUNTIME seed|verify [EXPECTED_VERSION]` accepts an
   explicit older version when testing an upgrade.
3. **Automated (recommended):** add the private key's PEM text once as the
   repository secret `SERVUS_UPDATE_SIGN_KEY` (Settings → Secrets and variables
   → Actions). After that, merging a version bump into `main` is the release:
   the **Release** workflow sees a version that has no tag yet, checks that
   every version number agrees and that the secret matches
   `desktop/update-public-key.pem`, builds the Windows and Linux installers,
   signs `servus-win32-x64.json` / `servus-linux-x64.json`, adds
   `SHA256SUMS.txt` and **publishes** the release `vVERSION` with download
   instructions for non-technical users. There is no draft step: installed
   apps are offered the update as soon as the workflow finishes, so merge a
   version bump only when `main` is ready for everyone. Pushes that leave the
   version unchanged release nothing.
4. **Manual alternative:** put the final installers in one folder, set
   `SERVUS_UPDATE_SIGN_KEY_FILE` to the private key file and run
   `node desktop/build/sign-release.cjs OUTPUT_FOLDER` (it refuses a mismatched
   key). Publish a GitHub release tagged `vVERSION` with the installers, the
   generated manifests and builder blockmaps. Do not include models, data, local
   logs, artifacts, profiles, provider credentials, or signing secrets.
5. Verify the public release and test an update from the prior installed
   version. Windows and Linux builds of a release must both be ready before
   making it latest; otherwise one OS will receive no update manifest.

Servus is released for Windows and Linux only; there is no macOS build. The
**Build desktop installers** workflow can still be started by hand to build
unsigned test artifacts without publishing anything. Ed25519 manifests are
implemented in Servus's provider because electron-updater 6.8.11 does not
implement the newer upstream signed-manifest configuration.

References:
[Electron security](https://www.electronjs.org/docs/latest/tutorial/security),
[NSIS packaging](https://www.electron.build/nsis),
[uv PyTorch selection](https://docs.astral.sh/uv/guides/integration/pytorch/).
