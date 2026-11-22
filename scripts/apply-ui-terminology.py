"""Reviewed shared UI terms override machine drafts in every supported locale."""

import json
import re
from pathlib import Path

root = Path(__file__).resolve().parents[1]
folder = root / "frontend/src/shared/i18n/locales"
terms = json.loads((root / "scripts/ui-terminology.json").read_text(encoding="utf-8"))
sources = json.loads((folder / "en.json").read_text(encoding="utf-8"))
for index, lang in enumerate(terms["languages"]):
    target = folder / f"{lang}.json"
    values = json.loads(target.read_text(encoding="utf-8"))
    for key in sources:
        if key.strip() in terms["terms"]:
            value = terms["terms"][key.strip()][index]
            values[key] = (" " if key.startswith(" ") else "") + value + (" " if key.endswith(" ") else "")
        if re.fullmatch(
            r"\s*(?:servus|Servus|LoRAs?|GGUF|SDXL|SD1\.5|MIT|Apache-2\.0|CUDA|CPU|GPU|API|MCP|RAM|VRAM|MiB|GiB|KiB|TiB|B|s|ms|v|fp16|bf16|fp32|Euler|DPM\+\+)\s*",
            key,
        ):
            values[key] = key
    # Remove obsolete source keys, keeping catalogs and coverage checks aligned.
    values.update(terms.get("overrides", {}).get(lang, {}))
    target.write_text(
        json.dumps({key: values[key] for key in sources if key in values}, ensure_ascii=False, indent=2)
        + "\n",
        encoding="utf-8",
    )
