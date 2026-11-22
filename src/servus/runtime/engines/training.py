"""Single-device UNet LoRA optimization, with frozen VAE and text encoders.

Diffusers/PEFT handle model architecture and adapter serialization. We own the
dataset preparation, bounded CPU cache, optimization loop and progress events.
"""

import gc
import random
import time
from pathlib import Path

from PIL import Image, ImageOps

from servus.core.config import Cancelled, UserError


def training_crop(image, resolution):
    """Resize then center crop; return SDXL's original-size/crop conditioning."""
    image = ImageOps.exif_transpose(image).convert("RGB")
    width, height = image.size
    scale = resolution / min(width, height)
    resized = (round(width * scale), round(height * scale))
    left = (resized[0] - resolution) // 2
    top = (resized[1] - resolution) // 2
    image = image.resize(resized, Image.Resampling.LANCZOS)
    return image.crop((left, top, left + resolution, top + resolution)), [
        height,
        width,
        top,
        left,
        resolution,
        resolution,
    ]


def load_pipeline(model, dtype):
    from diffusers import StableDiffusionPipeline, StableDiffusionXLPipeline

    cls = StableDiffusionXLPipeline if model["family"] == "sdxl" else StableDiffusionPipeline
    options = {"torch_dtype": dtype, "local_files_only": True, "use_safetensors": True}
    if model["family"] == "sd":
        options.update(safety_checker=None, requires_safety_checker=False)
    if model["format"] == "single":
        pipe = cls.from_single_file(model["path"], config=model["config_path"], **options)
    else:
        pipe = cls.from_pretrained(model["path"], variant=model.get("variant"), **options)
    pipe.set_progress_bar_config(disable=True)
    return pipe


class LoraRunner:
    def fit(self, model, dataset, config, folder, context, report):
        import numpy as np
        import torch
        import torch.nn.functional as functional
        from diffusers import DDPMScheduler
        from diffusers.utils import convert_state_dict_to_diffusers
        from peft import LoraConfig
        from peft.utils import get_peft_model_state_dict

        if not torch.cuda.is_available():
            raise UserError("Local training currently needs a CUDA-capable NVIDIA GPU.")
        torch.manual_seed(config["seed"])
        torch.cuda.manual_seed_all(config["seed"])
        generator = torch.Generator(device="cuda").manual_seed(config["seed"])
        choices = random.Random(config["seed"])
        dtype = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16
        report(phase="loading", message="Loading the base model", precision=str(dtype).split(".")[-1])
        context.update(1, "Loading the base model for training")
        pipe = load_pipeline(model, dtype)
        pipe.unet.requires_grad_(False)
        pipe.vae.requires_grad_(False).eval()
        pipe.text_encoder.requires_grad_(False).eval()
        if getattr(pipe, "text_encoder_2", None):
            pipe.text_encoder_2.requires_grad_(False).eval()
        context.check()

        # Encode images and captions separately; only one stage occupies the GPU.
        report(phase="preparing", message="Preparing image latents")
        pipe.vae.to("cuda", dtype=torch.float32)
        pipe.vae.enable_tiling()
        cache = []
        with torch.no_grad():
            for index, item in enumerate(dataset["items"]):
                context.check()
                path = Path(dataset["folder"]) / "images" / item["filename"]
                with Image.open(path) as original:
                    image, time_ids = training_crop(original, config["resolution"])
                pixels = torch.from_numpy(np.array(image, dtype=np.float32) / 127.5 - 1.0)
                pixels = pixels.permute(2, 0, 1).unsqueeze(0).to("cuda")
                latent = pipe.vae.encode(pixels).latent_dist.sample(generator=generator)
                latent = (latent * pipe.vae.config.scaling_factor).to(device="cpu", dtype=dtype)
                if not torch.isfinite(latent).all():
                    raise UserError(
                        "This model's VAE produced invalid training data. Try another base model."
                    )
                cache.append({"latent": latent, "time_ids": time_ids})
                context.update(
                    2 + 8 * (index + 1) / len(dataset["items"]),
                    f"Preparing image {index + 1}/{len(dataset['items'])}",
                )
        del pixels
        pipe.vae.to("cpu")
        torch.cuda.empty_cache()
        pipe.text_encoder.to("cuda", dtype=dtype)
        if getattr(pipe, "text_encoder_2", None):
            pipe.text_encoder_2.to("cuda", dtype=dtype)
        with torch.no_grad():
            for index, item in enumerate(dataset["items"]):
                context.check()
                values = pipe.encode_prompt(
                    item["caption"], device=torch.device("cuda"), do_classifier_free_guidance=False
                )
                cache[index]["prompt"] = values[0].to("cpu", dtype=dtype)
                if model["family"] == "sdxl":
                    cache[index]["pooled"] = values[2].to("cpu", dtype=dtype)
                context.update(
                    10 + 8 * (index + 1) / len(dataset["items"]),
                    f"Preparing caption {index + 1}/{len(dataset['items'])}",
                )
        del values
        scheduler = DDPMScheduler.from_config(pipe.scheduler.config)
        if scheduler.config.prediction_type not in {"epsilon", "v_prediction"}:
            raise UserError("This model's noise prediction format is not supported for training yet.")
        unet, pipeline_class = pipe.unet, type(pipe)
        del pipe
        gc.collect()
        torch.cuda.empty_cache()

        unet.add_adapter(
            LoraConfig(
                r=config["rank"],
                lora_alpha=config["rank"],
                init_lora_weights="gaussian",
                target_modules=["to_q", "to_k", "to_v", "to_out.0"],
            )
        )
        unet.to("cuda")
        parameters = [parameter for parameter in unet.parameters() if parameter.requires_grad]
        for parameter in parameters:
            parameter.data = parameter.data.float()
        unet.enable_gradient_checkpointing()
        unet.train()
        optimizer = torch.optim.AdamW(parameters, lr=config["learning_rate"], weight_decay=0.01)
        scaler = torch.amp.GradScaler("cuda", enabled=dtype == torch.float16)
        report(
            phase="training",
            message="Training LoRA",
            trainable_parameters=sum(p.numel() for p in parameters),
            cache_images=len(cache),
            prediction_type=scheduler.config.prediction_type,
        )
        completed = 0
        started = time.monotonic()
        overflows = 0

        def save(filename):
            state = convert_state_dict_to_diffusers(get_peft_model_state_dict(unet))
            state = {key: tensor.detach().cpu().contiguous() for key, tensor in state.items()}
            temporary = "saving.safetensors"
            pipeline_class.save_lora_weights(
                str(folder), unet_lora_layers=state, weight_name=temporary, safe_serialization=True
            )
            (folder / temporary).replace(folder / filename)
            report(checkpoint_path=str(folder / filename), checkpoint_step=completed)

        try:
            while completed < config["steps"]:
                context.check()
                optimizer.zero_grad(set_to_none=True)
                loss_value = 0.0
                for _ in range(config["gradient_accumulation"]):
                    context.check()
                    sample = choices.choice(cache)
                    latent = sample["latent"].to("cuda")
                    noise = torch.randn(latent.shape, device="cuda", dtype=dtype, generator=generator)
                    timestep = torch.randint(
                        scheduler.config.num_train_timesteps, (1,), device="cuda", generator=generator
                    )
                    noisy = scheduler.add_noise(latent, noise, timestep)
                    condition = None
                    if model["family"] == "sdxl":
                        condition = {
                            "text_embeds": sample["pooled"].to("cuda"),
                            "time_ids": torch.tensor([sample["time_ids"]], device="cuda", dtype=dtype),
                        }
                    with torch.autocast("cuda", dtype=dtype):
                        predicted = unet(
                            noisy,
                            timestep,
                            encoder_hidden_states=sample["prompt"].to("cuda"),
                            added_cond_kwargs=condition,
                            return_dict=False,
                        )[0]
                        target = (
                            noise
                            if scheduler.config.prediction_type == "epsilon"
                            else scheduler.get_velocity(latent, noise, timestep)
                        )
                        loss = (
                            functional.mse_loss(predicted.float(), target.float())
                            / config["gradient_accumulation"]
                        )
                    if not torch.isfinite(loss):
                        raise UserError(
                            "Training became unstable. Try a lower learning rate or another base model."
                        )
                    scaler.scale(loss).backward()
                    loss_value += loss.detach().item()
                scaler.unscale_(optimizer)
                torch.nn.utils.clip_grad_norm_(parameters, 1.0)
                old_scale = scaler.get_scale()
                scaler.step(optimizer)
                scaler.update()
                if scaler.get_scale() < old_scale:
                    overflows += 1
                    if overflows > 10:
                        raise UserError(
                            "Training gradients are unstable. Lower the learning rate and try again."
                        )
                    continue
                completed += 1
                elapsed = time.monotonic() - started
                report(
                    step=completed,
                    loss=round(loss_value, 6),
                    elapsed_seconds=round(elapsed, 1),
                    eta_seconds=round(elapsed / completed * (config["steps"] - completed)),
                    message=f"Step {completed} of {config['steps']}",
                )
                context.update(
                    18 + 80 * completed / config["steps"],
                    f"Training · step {completed}/{config['steps']} · loss {loss_value:.4f}",
                )
                if completed % config["save_every"] == 0:
                    save("checkpoint.safetensors")
            context.check()
            # Once the final optimizer step is complete, keep the resulting weights.
            save("lora.safetensors")
            return folder / "lora.safetensors"
        except Cancelled:
            if completed:
                save("checkpoint.safetensors")
            raise
