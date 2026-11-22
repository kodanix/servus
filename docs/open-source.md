# Open source and external components

[All guides](README.md) · [Home](../README.md)

All custom application code, UI, launch scripts, documentation and tests are
released under the MIT license in the repository root. There is no closed
application module, analytics integration, externally hosted font, or Servus
subscription requirement. Optional API connections use third-party services with
their own terms; local inference needs no paid API.

Version 0.14 adds MIT-licensed `keyring` and open-source platform helpers for
optional OS credential storage. Provider and container adapters are included in
Servus source. Podman is an open-source runtime option; Docker Desktop has
separate licensing terms. Container images and packages retain their licenses.
Commercial API models and Docker Desktop are not represented as MIT application
components.

## Application dependencies

Version 0.16 adds the MIT-licensed
[llama.cpp](https://github.com/ggml-org/llama.cpp) runtime for GGUF. Official
release binaries are pinned and SHA256-checked. Its CUDA build also needs
separately licensed NVIDIA runtime libraries; they are not described as
MIT/open-source application code. CPU and Metal alternatives and explicit
compatibility limits are documented in [GGUF](gguf.md). Search now uses DDGS
automatic provider selection before independent Bing RSS fallback.

Version 0.15 adds open-source
[Playwright](https://github.com/microsoft/playwright) (Apache-2.0) with
Chromium, [DDGS](https://github.com/deedy5/ddgs) (MIT), lxml (BSD-3-Clause), and
[RapidOCR](https://github.com/RapidAI/RapidOCR) (Apache-2.0). RapidOCR's bundled
OCR weights derive from PaddleOCR (Apache-2.0); ONNX Runtime is MIT and OpenCV
is Apache-2.0. Chromium contains components with their own notices. Search
queries go to public third-party search services, DDGS automatic provider
selection with Bing RSS fallback; their services and content are not
redistributed as Servus source. OCR runs locally on the CPU and requires no paid
vision API. These dependencies do not change imported models' licenses or the
Windows/NVIDIA platform boundary below.

| Component                                                   | License                   |
| ----------------------------------------------------------- | ------------------------- |
| React, Vite, TypeScript                                     | MIT                       |
| React Flow (`@xyflow/react`, `@xyflow/system`)              | MIT                       |
| Base UI (`@base-ui/react`, shared selects and suggestions)  | MIT                       |
| react-markdown, remark-gfm                                  | MIT                       |
| Lucide icons                                                | ISC                       |
| Inter font (bundled locally)                                | SIL Open Font License 1.1 |
| FastAPI, Uvicorn                                            | MIT / BSD-3-Clause        |
| MCP Python SDK (`mcp`, `mcp-types`)                         | MIT                       |
| psutil                                                      | BSD-3-Clause              |
| PyYAML, jsonschema                                          | MIT                       |
| Hugging Face Hub, Diffusers, Transformers, Accelerate, PEFT | Apache-2.0                |
| Safetensors                                                 | Apache-2.0                |
| PyTorch source                                              | BSD-3-Clause              |
| Pillow                                                      | MIT-CMU                   |
| NumPy                                                       | BSD-3-Clause              |
| Python                                                      | PSF-2.0                   |

Exact installed dependency inventories are in `python-dependencies.json` and
`frontend-dependencies.json`. Dependency packages retain their own licenses and
notices; the app's MIT license does not replace them. The Inter OFL notice is in
`third-party/Inter-OFL.txt`.

The automation editor uses the open-source
[React Flow library](https://github.com/xyflow/xyflow/blob/main/LICENSE). No Pro
package or hosted workflow service is required.
`scripts/collect-frontend-licenses.mjs` includes notices for every installed
runtime dependency, including React Flow's transitive dependencies, in
`frontend/public/third-party-notices.txt`.

Assistant orchestration, tools, UI and MCP integration are included in Servus's
MIT source. The official
[MCP Python SDK](https://github.com/modelcontextprotocol/python-sdk/tree/v2.3.0)
is pinned to 2.3.0. The default
[Qwen3-4B model](https://huggingface.co/Qwen/Qwen3-4B/tree/1cfa9a7208912126459214e8b04321603b3df60c)
declares Apache-2.0; its weights are downloaded separately and are not
redistributed in the application. No proprietary chat API is required. This does
not establish that the model's training data is all openly licensed.

## Two boundaries that matter

Insights, hardware heuristics, model skills and outgoing MCP connections are
also included in the MIT source. The three memory-selected Qwen3 starter models
declare Apache-2.0; exact pinned sources are documented in
[Insights](insights.md). Imported skills and independently installed servers
retain their own licenses. GitHub fetching imports one readable file; it does
not establish the licensing of an entire third-party repository.

**Downloaded weights are separate works.** Hugging Face includes permissively
licensed models, models with use restrictions, and models with no clear license.
The app displays the repository's declared license without treating it as
verified legal provenance or a guarantee that all training data is open. Local
files are marked "User supplied." Neither model weights nor generated images
are included in the source distribution. The starter model used for validation
is `segmind/SSD-1B`, whose model card declares Apache-2.0. That statement is the
publisher's declaration, not an audit of its training data.

**An NVIDIA GPU is not an entirely open-source computing stack.** The optional
CUDA-enabled PyTorch binary includes NVIDIA runtime components under NVIDIA
licenses, and it requires NVIDIA's driver. Your operating system and browser are
also separate platform software. Servus does not claim that these are open
source. `Setup-Servus.cmd -CpuOnly` uses the CPU build without the bundled CUDA
runtime. If "everything open source" includes the entire runtime and
platform, use CPU-only PyTorch on an open-source OS/browser; GPU acceleration on
this Windows/NVIDIA machine does not satisfy that stricter definition.

The application source and normal software dependencies are open source from the
start. There is no repository upload step in the installer or launcher.

The Train section is also fully included in the MIT-licensed application source
and uses the same local PyTorch/Diffusers/PEFT stack. Its current GPU training
implementation requires CUDA; CPU-only generation remains available, but
CPU-only training is not implemented. Trained LoRAs record their base model's
declared license; Servus's MIT license does not relicense model weights or user
datasets.
