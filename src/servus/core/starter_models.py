"""Pinned GGUF chat models. Sizes are publisher-reported bytes, not guesses.

Every entry needs no account and is pinned to an exact revision so a download is always the
file that was tested with the bundled chat engine. STARTERS are published by the model's own
maker and are kept only as the size reference for older installations. UNFILTERED are community
versions of the same models, changed so they no longer refuse requests; by the project owner's
decision they are the only models first start downloads and the model list offers. They are
always labelled as having no content filter.
"""

STARTERS = [
    {
        "key": "qwen3-0.6b",
        "repo": "Qwen/Qwen3-0.6B-GGUF",
        "revision": "23749fefcc72300e3a2ad315e1317431b06b590a",
        "filename": "Qwen3-0.6B-Q8_0.gguf",
        "size_bytes": 639446688,
        "params_b": 0.6,
        "license": "Apache-2.0",
    },
    {
        "key": "qwen3-1.7b",
        "repo": "Qwen/Qwen3-1.7B-GGUF",
        "revision": "90862c4b9d2787eaed51d12237eafdfe7c5f6077",
        "filename": "Qwen3-1.7B-Q8_0.gguf",
        "size_bytes": 1834426016,
        "params_b": 1.7,
        "license": "Apache-2.0",
    },
    {
        "key": "qwen3-4b",
        "repo": "Qwen/Qwen3-4B-GGUF",
        "revision": "bc640142c66e1fdd12af0bd68f40445458f3869b",
        "filename": "Qwen3-4B-Q4_K_M.gguf",
        "size_bytes": 2497280256,
        "params_b": 4,
        "license": "Apache-2.0",
    },
]


def _unfiltered(size, revision, quant, size_bytes, params_b):
    return {
        "key": f"qwen3-{size.lower()}-unfiltered",
        "repo": f"bartowski/mlabonne_Qwen3-{size}-abliterated-GGUF",
        "revision": revision,
        "filename": f"mlabonne_Qwen3-{size}-abliterated-{quant}.gguf",
        "size_bytes": size_bytes,
        "params_b": params_b,
        "license": "Apache-2.0",
        "unfiltered": True,
    }


# Same sizes, in the same order, as STARTERS.
UNFILTERED = [
    _unfiltered("0.6B", "685569d296a76f8189c3e88151ff36af1b65145e", "Q8_0", 639446976, 0.6),
    _unfiltered("1.7B", "fb7311cea48018c704b343c2ccabaa0cbc13f4f3", "Q8_0", 1834426304, 1.7),
    _unfiltered("4B", "22253b429533b604f50239136fc6b03300bd9ac6", "Q4_K_M", 2497280544, 4),
]
UNFILTERED_8B = _unfiltered("8B", "0e66e6f836c802246b69941780ec8ef32670dc09", "Q4_K_M", 5027784288, 8.2)

UNFILTERED_14B = _unfiltered("14B", "e42ad8d737563dc9c98f4cadf69b076394cec802", "Q4_K_M", 9001753696, 14.8)

# Shown in the app as one-click downloads, smallest first. By the project owner's decision the
# list holds only models without a content filter; any other GGUF model can still be added by
# its Hugging Face link.
GALLERY = [*UNFILTERED, UNFILTERED_8B, UNFILTERED_14B]


GIB = 1024**3


def usable_vram(profile):
    """Graphics memory the bundled chat engine can use, in bytes.

    The engine has an NVIDIA build for Windows only; on Linux it runs on the processor, so a
    graphics card there must not make a larger model look fast.
    """
    if profile.get("platform", "Windows") != "Windows":
        return 0
    return (profile.get("gpu") or {}).get("total_bytes") or 0


def recommended_index(profile):
    """Pick the strongest GGUF starter that fits comfortably in memory.

    Thresholds use GiB as reported by the OS: a "16 GB" computer reports about 15.7 GiB.
    Without a graphics card, replies are limited by CPU speed, so the 4B model is kept for
    computers with a GPU or plenty of memory (usually a fast machine); everyone else gets
    the quicker 1.7B model.
    """
    ram = profile.get("ram_total")
    if ram is None:
        original = profile.get("starter", {}).get("repo", "")
        return 2 if "4B" in original else 1 if "1.7B" in original else 0
    ram /= GIB
    vram = usable_vram(profile) / GIB
    if ram >= 30 or (vram >= 6 and ram >= 7.5):
        return 2
    return 1 if ram >= 7.5 else 0


def best(profile):
    """The model to suggest: larger ones act far more reliably, so a strong graphics card gets one."""
    vram = usable_vram(profile) / GIB
    if vram >= 11.5:
        return UNFILTERED_14B
    if vram >= 7.5:
        return UNFILTERED_8B
    return UNFILTERED[recommended_index(profile)]


def source(item):
    return f"https://huggingface.co/{item['repo']}/tree/{item['revision']}"


def starter(profile, small=False):
    # First start never downloads more than the 8B model (5 GB); the 14B one is a suggestion.
    suggested = best(profile)
    item = UNFILTERED[0] if small else UNFILTERED_8B if suggested is UNFILTERED_14B else suggested
    return {
        **item,
        "source": source(item),
        "name": item["repo"].split("/")[-1],
        "size_gb": round(item["size_bytes"] / 1e9, 2),
        "context": 4096,
    }


def fit(item, profile):
    """How a model will feel on this computer: "good", "slow", "too_large" or "unknown".

    A model that fits in graphics memory is fast whatever its size. Otherwise it runs on the
    processor, where speed falls with model size, so anything bigger than the recommended
    starter is honest about being slow. The memory estimate adds working space for the model
    and leaves room for the system; a model that does not fit is rated too large.
    """
    ram = profile.get("ram_total")
    if ram is None:
        return "unknown"
    size = item["size_bytes"]
    vram = usable_vram(profile)
    if vram and size * 1.2 + GIB <= vram:
        return "good"
    if size * 1.2 + 2.5 * GIB > ram + vram:
        return "too_large"
    comfortable = STARTERS[recommended_index(profile)]["params_b"]
    return "good" if item["params_b"] <= comfortable else "slow"


def gallery(profile, installed=()):
    """The one-click list for this computer. `installed` holds saved text model records."""
    suggested = best(profile)["key"]
    result = []
    for item in GALLERY:
        stem = item["filename"].removesuffix(".gguf")
        owned = next(
            (
                model
                for model in installed
                if model.get("repo") == item["repo"]
                and (model.get("name") == stem or str(model.get("path", "")).endswith(item["filename"]))
            ),
            None,
        )
        result.append(
            {
                **item,
                "unfiltered": bool(item.get("unfiltered")),
                "source": source(item),
                "fit": fit(item, profile),
                "recommended": item["key"] == suggested,
                "installed_id": owned["id"] if owned else None,
            }
        )
    return result
