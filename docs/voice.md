# Voice: read aloud and write down

[All guides](README.md) · [Home](../README.md)

Servus can read any text to you and turn recordings into text. Both happen on
your computer. No account, no key, and nothing you listen to or record is sent
anywhere.

![The Voice page with ten voices, a speed slider and a text field.](assets/voice.png)

## Listen to an answer

Press the **speaker** under an answer in a chat. The first time, Servus offers
to get the voices (about 0.4 GB, once). Press it again to stop.

## Make a sound file

Open **Models → Voice**, choose one of the ten voices and a speed, write or
paste a text and press **Listen**. **Save as MP3** keeps it under **Files**.

Or ask in a chat: _"Read this story aloud and give me an MP3"_.

The voices speak 31 languages: Arabic, Bulgarian, Croatian, Czech, Danish,
Dutch, English, Estonian, Finnish, French, German, Greek, Hindi, Hungarian,
Indonesian, Italian, Japanese, Korean, Latvian, Lithuanian, Polish, Portuguese,
Romanian, Russian, Slovak, Slovenian, Spanish, Swedish, Turkish, Ukrainian and
Vietnamese. **Chinese, Bengali and Urdu are not supported yet.** Servus
recognizes the language of a text by itself.

## Get the words of a recording

- In a chat: add the recording (MP3, WAV, M4A, OGG, OPUS or FLAC) and ask, for
  example _"Summarize this meeting"_.
- Under **Files**: open the recording and press **Write down what is said**.

The text is kept with the file, so Servus only has to listen once. A graphics
card is not needed; an hour of speech can take a while on an older computer.

## Which speech model

**Models → Voice → Speech to text** offers three sizes. The one in use also
serves the [microphone in the message box](dictation.md).

| Model                      | Download | Good for                                |
| -------------------------- | -------- | --------------------------------------- |
| **Whisper Base**           | 141 MB   | Clear speech in widely spoken languages |
| **Whisper Small**          | 464 MB   | Most people                             |
| **Whisper Large v3 Turbo** | 1.5 GB   | Accents and smaller languages; slower   |

Speech recognition makes mistakes, especially with names and noise. Check
important texts.

## Remove a model

**Models → Voice** has **Remove the voices** and a **Remove** button next to
every speech model. Your sound files and texts stay.

## Licenses

The voices are [Supertonic 3](https://huggingface.co/Supertone/supertonic-3)
under an OpenRAIL license. It allows commercial use and forbids harmful uses,
such as imitating real people without their consent. The Whisper models are MIT
licensed. Every file is pinned to one exact version and verified after the
download. Weights are stored under `<data>/speech-models/` and are not part of
backups.
