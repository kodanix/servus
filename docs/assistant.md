# What Servus can do for you

[All guides](README.md) · [Home](../README.md)

**Every conversation is an agent.** The model can search the web and operate the
application as soon as you ask; there is no switch to turn on. Chats made in
earlier versions were switched on by the update. The one exception is a chat
with an API model whose tool support is not verified: it only talks. Workspace access and **MCP &
tools** are under **Chat settings → Tools & workspace**.

In a chat it can, among other things:

- search the web, read a page and check the weather;
- make and change Excel tables, Word documents, PDFs and presentations, and read
  files you add ([Files](files.md));
- make pictures, and download the model it needs for that;
- calculate exactly, instead of guessing;
- find and download AI models from Hugging Face;
- remember things about you, when you ask (**Settings → Memory**);
- read a text aloud into an MP3 and write down what is said in a recording;
- look, copy, move and zip in folders you allow (**Settings → Folders**);
- set up projects, tasks and automations, and explain how Servus works.

The assistant works until the request is done and chooses sensible defaults
instead of asking you questions; afterwards it says what it chose. Folders on
your computer still need your permission each time a new folder is involved,
and nothing is deleted without your confirmation.

When a picture model does not work on your computer, Servus tries it again with
less memory, then another installed model, and at last a small tested one. If
nothing works, the answer names the reason.

## One request, ready to prompt

Ask for what you want in your own words, for example _"make a project that is a
text to image generator"_ or _"a project for realistic photos where I just type
a prompt"_. The assistant uses **Set up a project**, which in one step:

1. picks an image model. Without a special wish this is a tested one for this
   computer: Stable Diffusion XL with a graphics card of 8 GB or more, otherwise
   Stable Diffusion 1.5. If you name a model or a look, such as "realistic
   photos", it searches Hugging Face for it;
2. downloads it (4 to 7 GB, once; the chat shows the progress and waits);
3. creates the project and selects the model;
4. adds a LoRA when you asked for one. A style is enough, for example "with a
   watercolor LoRA"; a Hugging Face link works too.

Then press **Open project** in the chat, type a prompt and press
**Make picture**. Downloading does not count against the run's time limit.

A chat that can only talk says **Chat only** under its title. The internal capability instructions follow
the selected mode, including conversations created with older factory
instructions. Custom instructions remain editable and unchanged.

## Run limits

Chat settings > Tools & workspace > **Run limits** controls decisions per reply
(default **32**, range **1–128**) and time (default **30 minutes**, range
**1–240 minutes**). These are independent of token context and response length.
The budget is frozen with each submitted task, copied with
conversations/profiles and editable by the user; the assistant cannot raise its
own step/time allowance through `configure_this_chat`.

After the last allowed decision, Servus reserves one **answer-only** decision
within the existing time limit. It receives the saved results and no native
provider tool catalogue, and any attempted tool is rejected before dispatch. A
valid summary is saved; a malformed answer/tool attempt produces a deterministic
saved-results notice. Chat records `finish_reason: step_limit` and displays
where to adjust the budget. Genuine cancellation, timeouts, inference failures
and uncertain external outcomes keep their existing error semantics; there is no
automatic replay of old failed work.

New saved agents also default to 32 steps and support up to 128. Existing
explicit limits stay unchanged. An automation agent reaching its budget writes its
summary/results but stops the automation as incomplete, rather than letting
downstream nodes treat partial work as success. Larger budgets permit more work
and provider cost; duplicate-mutation receipts, failure limits, revocation and
cancellation remain active.

## Folders on this computer

You can ask for simple file work in plain words, with the
full path of the folder:

> Zip the photos folder inside C:\Users\Ana\Documents\Trip into photos.zip

**Servus asks you first.** The first time a request touches a folder, a question
appears above the message box showing the exact folder and your request. Nothing
happens until you press **Allow and continue**; **Don't allow** leaves everything
untouched. A folder you allowed stays shared until you remove it under **Chat
settings → Tools & workspace → Folders on this computer**, where you can also
share a folder in advance.

Inside a shared folder the assistant can:

- list files and read plain text files (up to 200 KB);
- create folders and new text files;
- copy, move or rename files and folders;
- create ZIP archives.

It cannot:

- delete anything, or overwrite a file that already exists;
- reach any folder you have not shared, including through shortcuts and links;
- use a whole drive, your whole home folder, or Servus's own data folder;
- run programs or commands on your computer.

Moving and renaming change where your files are, so share a specific folder
rather than a large one, and check the result. Small models misunderstand
requests more often; Servus refuses the common mistakes (for example renaming a
folder to `.zip` instead of zipping it), but a model can still pick the wrong
file. Saved agents and outside MCP clients never get access to these folders.

## Default model

Servus recommends a pinned **Qwen3-0.6B, 1.7B or 4B** based on RAM/VRAM. The
desktop welcome downloads a GGUF starter: approximately 0.64, 1.83 or 2.50 GB
for the pinned variants. The source-mode **Set up recommended starter** action
in Chat uses Transformers weights: approximately 1.2, 3.5 or 8.1 GB. These are
model downloads; runtime and temporary storage need additional space. All three
model families declare Apache-2.0. See
[desktop setup](desktop.md#install-and-chat). Setup also assigns the editable
Servus guide skill. See
[hardware selection and exact revisions](insights.md#hardware). Models are
shared under `data/text-models/`, imported once and loaded on demand. Public
models need no account.

Enabling the assistant selects the installed default when available. You can
then choose another compatible model in the composer. A model that chats well
may still produce invalid tool decisions. Servus validates decisions and reports
errors; it does not treat ordinary prose as executable instructions. Local
tool-decision validation has included Qwen3-4B. This does not guarantee every
model's tool reliability or a particular CPU/GPU response time; see
[validation scope](validation.md#scope).

## Things to ask

Web search, readable webpages, project downloads and a private browser are now
built in. Ask for source links, name a download project, or choose it under
**Chat settings → Tools & workspace**. The composer paperclip accepts screenshots for
local text extraction. See [web tools and screenshot limits](web-tools.md).

- “Create a project called Mountain studies.”
- “Use my installed SSD-1B model to make a landscape workflow for a mountain
  lake at sunrise and a forest in autumn. Use the best preset and save it.”
- “Run the saved Mountain studies workflow.”
- “Inspect `publisher/repository` and import it as a text model if supported.”
  Replace the repository with a real one.
- “List my image models and add the label favorites to this model.”
- “Configure this project with the portrait shape, seed 42 and the balanced
  preset.”
- “Import the images from `C:\MyDataset` into this project, then show me the
  captions.” Use an existing image folder.
- “Train an SDXL LoRA from this captioned dataset for 100 steps using this
  compatible base model.” Training keeps the existing Train page's requirements.

The assistant can discover installed models/projects, inspect and import
supported Hugging Face or local models, label/organize image models, manage
project settings, save and run visual flows, generate/favorite images, manage
datasets/captions and start supported image LoRA training. It can change its own
chat model and ordinary generation settings for future replies. The complete
catalogue is visible under **MCP & tools** and in the
[tool reference](mcp.md#tool-reference).

Text-model inspection can also report repository metadata and safetensors totals
for an unsupported architecture. It returns `can_import: false` with the
compatibility reason; fetching metadata does not mean the installed runner can
execute the model. GGUF repositories return quantization `variants`: pass the
chosen `filename` to inspection/import, including the first shard of split
models. No selection means no weights are downloaded. Known special-fork files,
patches and projectors have explicit exclusions; actual architecture support is
checked by llama.cpp on load. Unknown totals stay unknown. Repository totals may
include several variants and are separate from a selected download's size.
GB/GiB display values accompany byte counts. See [GGUF](gguf.md).

It uses Servus's existing generation presets and compatibility checks. “Best”
selects the highest preset; it is not automatic quality scoring or a guarantee
of the best possible image. Creating a workflow only saves it. Ask to run it
when you want images.

## Automatic tasks and deletion

Requested imports/downloads, configuration changes,
workflow runs, generation and training run automatically. No additional approval
step is inserted for those operations. The assistant may ask for an essential
missing model, subject, dataset or folder.

**Permanent project deletion is the exception.** The model can prepare a
request, but has no confirmation/deletion tool. A card shows the pending
deletion. Choose Review deletion, inspect the folder and preservation plan, and
type the exact project name to delete it; choose Keep project to reject it.
Requests expire after one hour. Existing project ownership and
model-preservation checks still apply. External MCP deletion requests are
reviewed in **MCP & tools**. See [project management](projects.md).

## Results, stopping and privacy

Each assistant message shows its actions with arguments, outcome and status.
Expand a card to inspect details. A saved image workflow has **Open saved
flow**, which opens its nodes and arrows in Automation. The old browser draft is
backed up in `servus.automation.previousDraft` when following this link; save
important drafts with Automation's Save button.

Queued jobs are awaited before the assistant receives their outcome. **Stop
reply** cancels the assistant and its current child job cooperatively. Loading weights or
finishing a file operation may take time to stop. Completed changes, downloads,
images and trained checkpoints remain; there is no rollback. A server restart
marks interrupted jobs as stopped rather than repeating them automatically.

Chats remain isolated. Only explicitly shared reference chats are included, with
the same one-way selection rules as ordinary Text. There is no tool for listing
or reading other chat transcripts. Action history and request snapshots are
local files/catalogue records and can contain prompts and local paths. MCP
clients receive workspace information and the results of their own requests; do
not give an MCP token to a client you do not trust.

## Scope and limits

The built-in tools operate app services without arbitrary shell commands or
package installation. Model discovery/downloads contact Hugging Face.
Private/gated repositories use a pre-existing Hub login or `HF_TOKEN`; to enter
a token for one import, use the normal model-import dialog. Tokens are never
model tool arguments.

Optional [Extensions](extensions.md) add per-model instructions and explicitly
allowed external MCP tools. External servers can have their own
filesystem/network capabilities; inspect them before enabling. Assistant mode
can use `workspace_insights` to explain real hardware/storage, and
`list_extension_tools` / `call_extension_tool` to use configured tools. External
deletion-like tools require human confirmation under Add-ons → Activity.
Plain chat still cannot call tools.

The coordinator allows up to twelve model decisions per message, retries invalid
decisions a bounded number of times and stops after two consecutive tool
failures. A child job wait is capped at thirty minutes and requests cancellation
on timeout. Long training runs can be launched directly from Train or an MCP
client without an assistant wait. Assistant decisions have a separate context
budget, described in [Text](text.md).

The external [MCP server](mcp.md) is optional and independent of this chat
switch. You do not need to enable MCP or create a token to use the assistant
inside Servus.
