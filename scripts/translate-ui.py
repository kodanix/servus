"""Regenerate draft UI catalogs locally using MIT-licensed M2M100; never sends app/user data.

Development-only tool. Review translations before release; no translation model ships in Servus.
"""

import argparse
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LOCALES = ROOT / "frontend/src/shared/i18n/locales"
REPO = "facebook/m2m100_418M"
REVISION = "55c2e61bbf05dfb8d7abccdc3fae6fc8512fd636"
LANGUAGES = ["hu", "es", "fr", "pt", "zh", "hi", "ar", "bn", "ru", "ur"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "artifacts/translation-drafts")
    args = parser.parse_args()
    output_dir = args.output.resolve()
    if output_dir == LOCALES.resolve() or LOCALES.resolve() in output_dir.parents:
        parser.error("Drafts cannot overwrite shipped catalogs. Review them before applying.")
    import torch
    from transformers import M2M100ForConditionalGeneration, M2M100Tokenizer

    output_dir.mkdir(parents=True, exist_ok=True)
    torch.set_num_threads(4)
    tokenizer = M2M100Tokenizer.from_pretrained(REPO, revision=REVISION, src_lang="en")
    device = "cuda" if torch.cuda.is_available() else "cpu"
    model = (
        M2M100ForConditionalGeneration.from_pretrained(
            REPO,
            revision=REVISION,
            torch_dtype=torch.float16 if device == "cuda" else torch.float32,
        )
        .to(device)
        .eval()
    )
    source = json.loads((LOCALES / "en.json").read_text(encoding="utf-8"))
    for lang in LANGUAGES:
        target = output_dir / f"{lang}.json"
        shipped = json.loads((LOCALES / f"{lang}.json").read_text(encoding="utf-8"))
        existing = json.loads(target.read_text(encoding="utf-8")) if target.exists() else {}
        keys = sorted((key for key in source if key not in shipped and key not in existing), key=len)
        for start in range(0, len(keys), 24):
            batch = keys[start : start + 24]
            # Variables are separate segments, so translation cannot drop or alter them.
            parts = [re.split(r"(\{[A-Za-z_][A-Za-z_0-9]*\})", key) for key in batch]
            texts = list(
                dict.fromkeys(
                    part.strip()
                    for row in parts
                    for part in row
                    if part.strip() and not re.fullmatch(r"\{\w+\}", part)
                )
            )
            if texts:
                encoded = tokenizer(
                    texts, return_tensors="pt", padding=True, truncation=True, max_length=512
                ).to(device)
                with torch.inference_mode():
                    output = model.generate(
                        **encoded,
                        forced_bos_token_id=tokenizer.get_lang_id(lang),
                        max_new_tokens=220,
                        num_beams=3,
                    )
                translated = dict(
                    zip(texts, tokenizer.batch_decode(output, skip_special_tokens=True), strict=True)
                )
            else:
                translated = {}
            for key, row in zip(batch, parts, strict=True):
                value = "".join(
                    (" " if part.startswith(" ") else "")
                    + translated[part.strip()].strip()
                    + (" " if part.endswith(" ") else "")
                    if part.strip() in translated
                    else part
                    for part in row
                )
                existing[key] = value or key
            target.write_text(json.dumps(existing, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            print(f"{lang}: {min(start + 24, len(keys))}/{len(keys)}", flush=True)
    print("Translation drafts complete. Review UI and terminology before release.", flush=True)


if __name__ == "__main__":
    main()
