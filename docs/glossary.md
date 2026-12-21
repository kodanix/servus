# Glossary: AI words in plain language

[All guides](README.md) · [Home](../README.md)

Short explanations of words you may meet in Servus and when reading about local
AI. You do not need to know any of them to use the app.

| Word                    | What it means                                                                                                                                             |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **AI model**            | The large file that does the "thinking". It turns your message into an answer. Different models differ in size, speed and quality.                        |
| **Local AI**            | AI that runs on your own computer instead of on a company's servers. It works offline and keeps your text on your machine.                                |
| **Open model**          | A model whose maker lets anyone download and use it, usually free of charge under a published license.                                                    |
| **LLM**                 | "Large language model": the kind of AI model that reads and writes text. Chat models are LLMs.                                                            |
| **Chat model**          | A model made for conversation: you write, it replies.                                                                                                     |
| **Image model**         | A model that creates pictures from a written description, such as Stable Diffusion or FLUX.1.                                                             |
| **Prompt**              | What you type to the model: your question or instruction.                                                                                                 |
| **Hugging Face**        | A website where people and companies share AI models. Servus downloads models from there.                                                                 |
| **GGUF**                | A file format for chat models that runs well on home computers. A GGUF model is a single file ending in `.gguf`.                                          |
| **Parameters (B)**      | A rough measure of a model's size. "4B" means four billion parameters. More usually means smarter, slower and bigger.                                     |
| **Quantization**        | A way of shrinking a model so it fits on ordinary computers, with a small loss of quality. Names like `Q4_K_M` or `Q8_0` describe how much it was shrunk. |
| **RAM (memory)**        | Your computer's working memory. A model must fit in it to run. 8 GB is enough for small models; 16 GB or more is comfortable.                             |
| **CPU (processor)**     | The main chip in every computer. All chat models offered in Servus can run on it.                                                                         |
| **GPU (graphics card)** | An extra chip that can run AI models much faster. Helpful, not required.                                                                                  |
| **VRAM**                | The memory on a graphics card. A model that fits in VRAM replies fastest.                                                                                 |
| **Token**               | A piece of a word. Models read and write in tokens; 100 tokens are about 75 English words.                                                                |
| **Context**             | How much text the model can keep in mind at once: your conversation so far plus any documents. Servus sizes this automatically.                           |
| **Offline**             | Without an internet connection. Local models work offline once downloaded.                                                                                |
| **Assistant**           | A switch in each chat. When on, the model can also do things, such as search the web or work with your Servus projects.                                   |
| **Tool**                | One thing the assistant can do, for example "search the web" or "read a web page".                                                                        |
| **Hallucination**       | When a model states something false as if it were true. All models do this sometimes, so check important facts.                                           |
| **Provider / API**      | An online AI service you can optionally connect with your own account. Chats using it are sent to that service.                                           |
| **API key**             | A secret code from an online AI service that lets an app use your account. Not needed for local models.                                                   |
| **Project**             | A folder in Servus that keeps related files, pictures and settings together.                                                                              |
| **Task**                | A saved, reusable job in Servus, such as "summarize my notes", that you can run again with new input.                                                     |
| **LoRA**                | A small add-on file that teaches an image model a particular style or subject.                                                                            |
| **MCP**                 | A standard way to connect extra tools to AI apps. An advanced feature you can ignore at first.                                                            |
| **Open source**         | Software whose code is public, so anyone can inspect, use and improve it. Servus is open source under the MIT license.                                    |

## Related guides

- [Getting started](getting-started.md)
- [Choosing a model](choosing-a-model.md)
- [Frequently asked questions](faq.md)
