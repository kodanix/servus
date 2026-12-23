"""Answers to "how do I…" about Servus itself, so a model never has to guess where a button is."""

from servus.modules.assistant.toolset import words

TOPICS = {
    "ask chat message start new conversation": "Chat: press New chat, write what you want in your own words and press Enter. Servus answers or does it with its tools. Stop ends a reply. Hover over a message to copy it, edit it or try again.",
    "attach add upload file document excel word pdf picture photo drop": "Press the + next to the message box, or drop a file on the chat. Servus reads Excel, CSV, Word, PowerPoint, PDF, text, pictures and sound recordings up to 50 MB. Everything added or made is kept under Files.",
    "files find open rename delete made deleted chat left space spreadsheet presentation download save": "Files shows everything Servus made and everything you added. Click a file to preview it. Its menu opens it in your own program, shows it in its folder, renames or deletes it. Deleting a chat also deletes its files and pictures unless you untick that. Files left from chats deleted earlier can be removed there in one step.",
    "model download install change switch choose chat bigger smarter faster slow": "Models > Chat lists models tested for this computer, with one-click download. The model name at the top of a chat switches between installed models. A smaller model answers faster, a bigger one is smarter.",
    "hugging face link gguf other custom model import": "Models > Find more searches Hugging Face. You can also paste a Hugging Face link there, or simply ask in a chat to download a model.",
    "api key openai anthropic claude gemini openrouter groq mistral cloud chatgpt provider ollama": "Models > Cloud AI: choose a service, paste your own API key and press Connect. Its models then appear in the model menu of every chat. The key is stored in the system's safe key store, and what you write to such a model is sent to that service.",
    "image picture create generate art draw photo": "Ask for a picture in a chat, or open Create, describe the picture and press Generate. The first picture downloads an image model once. A graphics card with 8 GB makes pictures in seconds; without one it takes several minutes.",
    "lora train style character training dataset own": "Create > a project > Train: add 15 to 40 pictures of one style or character, check their captions and start. Training needs an NVIDIA graphics card. The finished LoRA can be chosen next to the image model.",
    "video animate movie": "Servus cannot make videos or music yet. It makes pictures, documents, spreadsheets, presentations and spoken audio.",
    "automation workflow schedule every day week repeat task routine agent": "Automations: describe a routine with blocks, or start from a ready example, and run it by hand. Tasks can run on a schedule, for example every morning.",
    "folder computer permission share copy move zip access": "Name the folder in a chat. Servus asks for your permission first and never deletes or overwrites your files. Allowed folders are listed in Settings > Folders, where you can take the permission back.",
    "remember memory forget facts about me": "Tell Servus in a chat what to remember. Settings > Memory shows every remembered fact and lets you remove it.",
    "privacy data local offline internet private safe": "Chats, files and models stay on this computer. Servus uses the internet only to download models and updates, to search or read the web when you ask, and for a cloud AI you connected yourself.",
    "update version new install restart upgrade": "Servus checks for updates and downloads them in the background. When one is ready, press Restart to update at the top; the app reopens updated by itself.",
    "language theme dark light text size settings appearance": "Settings (the gear at the bottom left) has language, light or dark theme, how much of the computer Servus may use, folders, memory and updates.",
    "slow memory performance speed computer fast use high low resources": "Settings > Performance decides how much of the computer Servus may use. High is fastest. A smaller chat model also answers faster.",
    "backup move library storage space delete free": "Settings > Storage shows what takes space, makes a backup and moves the library to another drive.",
    "voice dictate speak microphone whisper": "Press the microphone in the message box and speak. The first time, a small speech model is downloaded; speech is turned into text on this computer. Models > Voice has a quicker and a more accurate one.",
    "read aloud text to speech voice listen audio sound mp3": "Press the speaker under an answer to hear it. Models > Voice gets the voices, lets you choose one of ten and saves any text as an MP3 file. The voices speak 31 languages, but not Chinese, Bengali or Urdu.",
    "transcribe recording audio interview meeting sound to text": "Attach the recording to a chat and ask for its text, or open it under Files and press Write down what is said.",
    "connect mcp tools skill extension plugin email github": "More > Add-ons connects extra tools and skills. Advanced features must be on in Settings.",
}


def help_for(question):
    wanted = words(question)
    ranked = sorted(
        TOPICS, key=lambda key: (-3 * len(wanted & words(key)) - len(wanted & words(TOPICS[key])), key)
    )
    return {"help": [TOPICS[key] for key in ranked[:2]]}
