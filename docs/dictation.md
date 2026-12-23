# Voice dictation and live resources

[All guides](README.md) · [Home](../README.md)

In Chat, click the **microphone** or press **Ctrl+Shift+Space**. On first use, select **Set up dictation** to
download the multilingual Whisper Small model (486 MB / 464 MiB), or simply ask in a
chat to download Whisper. **Models → Voice** has a quicker and a more accurate
one, see [Voice](voice.md). Once ready,
words appear in your draft while you speak. The most recent words may change as
the model hears more context. **Send** or **Enter** stops the microphone,
finishes transcribing the remaining audio, and sends the complete draft once.
You can also stop dictation first and review the text before sending. Cancelling
final transcription or leaving Chat cancels the pending send; a recognition
error keeps the draft for review.

**Settings → Voice** controls the Chat microphone. When enabled,
**Microphone device** selects the system default or a specific input. Both
choices are remembered on this device. Opening Settings or enabling the feature
does not start capture. Opening the device picker can request audio permission
to identify available microphones; that temporary stream is stopped immediately
after listing them and is never sent for transcription. The selected device is
used for subsequent recordings. If it is unplugged, Servus reports it as
unavailable instead of silently using another microphone. Disabling the feature
stops any current dictation. Device lists and selection follow the browser's
[media enumeration](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/enumerateDevices)
and
[device constraints](https://developer.mozilla.org/en-US/docs/Web/API/MediaTrackConstraints/deviceId).

Each dictation is limited to two minutes. Cancel or switching away stops the
microphone and pending recognition; words already visible remain in your draft.
Typing a manual edit also stops recognition so late updates cannot overwrite
your correction. Late results cannot go into another chat. **Undo dictation**
restores the draft from before the last dictation while that draft remains
unedited. If the combined text exceeds the draft limit, the recognized
transcript remains available to copy. Dictation sends only after an explicit
Send/Enter action; it never enables Assistant mode or switches the chat model.

Settings contains only the microphone checkbox and device selector. The advanced
vocabulary, correction, warm-period and voice-command controls are removed from
this UI. Existing server preferences remain compatible through
`GET /api/dictation/status` and `PUT /api/dictation/preferences`; no saved
preference is silently reset. Vocabulary hints and the last 500 draft characters
can still help names and borrowed words when configured.

The optional API preference for **draft voice commands** remains off by default.
When configured, “new paragraph” inserts a paragraph and “delete last sentence”
removes only text spoken in the current dictation. These deterministic commands
cannot send messages or execute app actions.

## Local processing

- [faster-whisper](https://github.com/SYSTRAN/faster-whisper) runs the pinned
  model you chose, by default the
  [multilingual Small model](https://huggingface.co/Systran/faster-whisper-small)
  in a separate CPU process with int8 weights and at most four threads. The
  process stays ready for one minute by default; the API retains the
  configurable warm period. No speech API key, cloud transcription or separate
  FFmpeg installation is required.
- Language is detected across speech segments/windows, rather than imposed from
  the UI language. The original language is transcribed, not translated.
  Optional draft context (last 500 characters) and vocabulary hints help with
  names and mixed languages. Very short, noisy or borrowed words may still be
  wrong; this is not a guaranteed per-word classifier.
- Audio and the interim transcript are held in memory, not written as recordings
  to the project or task database. The inserted draft and subsequently sent
  message follow normal chat persistence.
- Live capture uses an AudioWorklet to produce mono 16 kHz PCM. One ordered HTTP
  request runs at a time, at most six seconds per chunk; pending browser audio
  is bounded to 24 seconds. If recognition falls behind that limit, capture
  stops with an inline explanation and keeps the visible draft. The server keeps
  a rolling window of at most 30 seconds and expires abandoned sessions after
  three minutes. No WebSocket or cloud speech service is involved.
- Stable word prefixes use agreement between consecutive timestamped hypotheses,
  following the local-agreement idea in
  [Whisper-Streaming](https://arxiv.org/abs/2307.14743), with original
  bounded-session code. Stable timestamps trim old audio; an uncertain window is
  finalized after 24 seconds to bound repeated work. This is an engineering
  tradeoff, not a proof of transcription accuracy. Word timing comes from
  [faster-whisper](https://github.com/SYSTRAN/faster-whisper#word-level-timestamps).
  Silence filtering, accents, punctuation and mixed-language words can still
  cause mistakes.
- Setup uses the download queue, resumes interrupted files and checks their
  pinned SHA-256 hashes. Normal transcription is offline and does not occupy the
  chat inference queue. Only one dictation transcribes at a time; cancellation,
  failure and a five-minute timeout dispose of the speech process. Successful
  recordings reuse only the loaded model during the warm period, not previous
  audio or transcript context.
- Even with immediate idle release selected, a live session retains its speech
  worker between nearby updates (up to ten idle seconds), then releases it after
  the final update. Explicit cancellation during recognition terminates the
  worker. The older complete-file `POST /api/dictation/transcribe` remains
  available, with the existing 16 MiB/two-minute bounds.
- Weights are stored under `<data>/speech-models/whisper-small-<revision>/`. The
  first-use Chat setup panel exposes the path and a verification action. If
  verification removes a damaged file, select setup again to download the
  replacement. This reproducible speech cache is separate from the movable
  image/text model library and is not included in current backups; set it up
  again on a restored installation.

The model and faster-whisper are MIT licensed. Bundled native libraries retain
their own licenses; desktop dependency notices cover these alongside the rest of
the runtime. Recordings of any length are written down from a chat or under
**Files**, see [Voice](voice.md).

## Two resource counters

**Servus resources** sits above **Computer load** in the lower-left corner. Both
update every 2.5 seconds while the app is visible, animate between measurements,
and respect reduced motion. Select a counter for details.

The app counter sums Servus's current process tree, including model, dictation
and private browser workers. In desktop mode it also includes Electron when its
parent identity is verified. In source/browser mode, the user's web browser is
excluded. Separate Docker/Podman services are not part of this process tree.

CPU is
`100 × change in process CPU seconds / (elapsed seconds × logical CPU count)`,
so 100% means the whole machine's CPU capacity. Memory is summed resident
working sets, which can count shared pages more than once. GPU compute memory is
shown only when the driver attributes it to those processes; unknown values are
not treated as zero. The expanded view includes I/O rates and process count.

Each ring shows the largest known CPU/RAM/VRAM share (the whole-computer ring
also includes GPU utilization). Both counters and their detail bars use green
below 50%, amber at 50–74%, orange at 75–89%, and red at 90–100%. Light mode
uses darker shades for contrast. Unavailable readings use a gray track and a
dash. Percentages and translated Low/Moderate/High/Very high labels remain
visible in the details. After five continuous seconds at 90% or above, the ring
gains a gentle pulse; dropping below that level or losing readings stops it.
Reduced motion disables the pulse. High utilization is not a benchmark score or
proof of a fault.

## Developer map

Live clients create `POST /api/dictation/sessions` with optional `context` (at
most 500 characters), then send raw **signed 16-bit little-endian mono PCM at 16
kHz** to `POST /api/dictation/sessions/{id}/chunks?sequence=0&final=false`.
Sequence numbers increase from zero; chunks are at most 192,000 bytes. Responses
distinguish `committed_text`, `partial_text` and their combined `text`. Send
`final=true` on the last chunk, including an empty chunk if the last audio
already went through. `DELETE /api/dictation/sessions/{id}` cancels recognition.
The normal client/origin boundary applies to every mutation.

Only one live session is accepted per app instance. An exact duplicate of the
most recent chunk returns its cached response; changed or out-of-order retries
end the session instead of appending audio twice. Finished responses expire
after 30 seconds; abandoned sessions after three minutes. Sessions, audio and
draft hints never become queued persistent jobs. Existing complete-file
transcription callers can keep using the original endpoint.

| Responsibility                                               | Location                                                                        |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| Speech setup, verification and endpoints                     | `src/servus/modules/dictation/`                                                 |
| Bounded audio decoding, reusable CPU worker and idle release | `src/servus/runtime/dictation.py`                                               |
| Recording lifecycle, transcript insertion and preferences    | `frontend/src/features/dictation/`, `features/chat/components/ChatComposer.tsx` |
| Process samples                                              | `src/servus/infrastructure/desktop/resources.py`                                |
| Shared resource display                                      | `frontend/src/features/workspace/ComputerLoad.tsx`                              |
| Audio-only desktop permissions                               | `desktop/src/paths.cjs`, `main.cjs`                                             |

`scripts/validate_dictation.py <synthetic-audio-file> --data-dir <folder>`
explicitly downloads/verifies the speech model if needed and checks an English
sample containing “dictation”. It never accesses a microphone. Automated tests
cover setup recovery, subprocess cleanup, draft insertion, cancellation and
permissions; physical microphones and actual accents require user testing.

`scripts/validate_live_dictation.py <synthetic-audio-file> --data-dir <folder>`
requires already-installed weights and performs no downloads. It checks interim
and final transcription with one reused worker. Automated checks cover capture,
cancellation, undo, permissions, language configuration and responsive controls.
Physical microphones and real multilingual accents require validation on the
target machine.
