# Train: teach Servus a style, person or thing

[All guides](README.md) · [Home](../README.md)

Open **More → Train**, choose a folder with 10 to 30 pictures, give it a name and
press **Start teaching**. It needs an NVIDIA graphics card. The first time, Servus
downloads extra parts of several GB.

Train creates a **LoRA**: a small adapter that teaches an installed
model a style or subject. The original base model is frozen and its files are
not overwritten. Training and generation run on the same local queue, so they do
not compete for the GPU.

## Workflow

1. Open **More → Train**. Choose an active project and an installed SD 1.x or
   SDXL base model, then name the LoRA.
2. Add an image folder. Servus copies supported files into the project and
   creates thumbnails. Matching `.txt` files supply captions; a shared caption
   fills images without one. Source images and text files stay untouched.
3. Review captions. Every image needs a caption before a run can start. Describe
   the visible subject and style consistently. A distinctive word can help
   invoke the learned concept in future prompts, but learning is not guaranteed
   by a trigger word alone.
4. Choose Quick try (100 steps/rank 4), Balanced (500/rank 8), or Longer run
   (1,000/rank 16). The default 512-pixel resolution reduces memory use.
   Advanced settings expose steps, resolution, rank, learning rate, accumulation
   and seed.
5. Start training. Run history shows preparation, optimizer steps, loss,
   training time and an estimate after the first completed step. Loading and
   dataset preparation are additional to the displayed optimizer time. Loss is
   training error, not a visual-quality score.
6. Use **Use LoRA** after completion to select the adapter and its exact base
   model in the image studio. Generate comparison images and adjust strength or
   training settings. **Save weights** downloads a portable safetensors copy;
   **Open run folder** reveals the original.

Start with a focused collection of clear images. The UI suggests 10–30 examples
as a practical starting point, not a minimum or a promise of quality. Input
images are resized to fill a square and center-cropped. Keep the subject inside
that crop. Diverse views and captions help reduce memorization.

## Requirements and supported scope

- A working CUDA-capable NVIDIA GPU and the normal inference dependencies. This
  version does not train on CPU or Apple MPS. Generation's existing CPU mode
  remains available.
- SD 1.x and SDXL UNet LoRA training, including compatible local single-file
  models and Diffusers folders. The VAE and text encoders remain frozen. FLUX
  training, full-model training, text-encoder training and automatic caption
  generation are not implemented.
- Public or private models must already be imported. Training loads those local
  files with `local_files_only=True`; datasets, captions and weights are not
  uploaded.
- The native training validation covers the SSD-1B SDXL-compatible adapter. SD
  1.x uses the same implemented loop with its own prompt conditioning, but was
  not separately trained against a large SD 1.x checkpoint in this validation.
- Memory needs depend on the model and settings. Batch size is one, gradient
  checkpointing is enabled, trainable parameters use float32, and frozen model
  computation uses BF16 where supported or FP16 with gradient scaling. Images
  and prompt embeddings are cached on CPU after separate GPU preparation stages.

## Datasets and reproducibility

Folder imports accept PNG, JPEG, WebP and BMP, up to 200 images, 50 MB per file,
30 megapixels per image and 2 GB total. Images must be at least 64 pixels in
both dimensions. Subfolders are not traversed. Rejected files are listed in the
UI. There is no face recognition, inferred captioning or remote processing.

Each run captures the captions and dataset manifest at queue time. Later caption
edits affect future runs. Source image hashes, base-model metadata, requested
settings, package versions and random seed are recorded. Fixed seeds improve
repeatability but cannot guarantee bit-identical results across devices or
library versions.

```
Projects/<project>/training/
  datasets/<dataset-id>/
    dataset.json
    images/
    thumbnails/
  runs/<run-id>/
    run.json
    dataset.json
    base-model.json
    metrics.jsonl
    checkpoint.safetensors
    lora.safetensors
```

`checkpoint.safetensors` keeps the latest periodic weight snapshot, normally
every 100 optimizer steps. `lora.safetensors` is the completed adapter. Both are
written through a temporary file and atomic replacement. The run record keeps
the most recent 200 loss values for the chart; the JSONL log retains every
recorded optimizer update.

## Stopping and recovery

**Stop training** requests cooperative cancellation. Loading a component or an
individual forward/backward operation must finish before cancellation can be
observed. After at least one completed optimizer step, an orderly cancellation
saves the latest adapter weights. Cancelled runs are not automatically added as
finished models. Their saved weights can still be downloaded or imported
manually with the correct model family and original base model.

An interrupted process is marked failed on the next startup, preserving existing
snapshots. These snapshots contain **adapter weights only**, not optimizer/RNG
state. Exact resume is not implemented. **Repeat setup** fills the form for a
new run starting from the original base model; it does not resume a checkpoint.
Keep this distinction in mind when planning a long run.

## Implementation references

The local implementation uses the public
[Diffusers LoRA training APIs](https://huggingface.co/docs/diffusers/training/lora),
the
[versioned SDXL training reference](https://github.com/huggingface/diffusers/blob/v0.36.0/examples/text_to_image/train_text_to_image_lora_sdxl.py),
and
[PEFT LoRA adapters](https://huggingface.co/docs/peft/package_reference/lora).
Servus's code is MIT licensed; dependencies and base/derived model weights
retain their applicable licenses. No cloud training service is required.
