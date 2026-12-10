"""Pinned official GGUF starter files. Sizes are publisher-reported bytes, not guesses."""

STARTERS = [
    {
        "repo": "Qwen/Qwen3-0.6B-GGUF",
        "revision": "23749fefcc72300e3a2ad315e1317431b06b590a",
        "filename": "Qwen3-0.6B-Q8_0.gguf",
        "size_bytes": 639446688,
    },
    {
        "repo": "Qwen/Qwen3-1.7B-GGUF",
        "revision": "90862c4b9d2787eaed51d12237eafdfe7c5f6077",
        "filename": "Qwen3-1.7B-Q8_0.gguf",
        "size_bytes": 1834426016,
    },
    {
        "repo": "Qwen/Qwen3-4B-GGUF",
        "revision": "bc640142c66e1fdd12af0bd68f40445458f3869b",
        "filename": "Qwen3-4B-Q4_K_M.gguf",
        "size_bytes": 2497280256,
    },
]


GIB = 1024**3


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
    vram = ((profile.get("gpu") or {}).get("total_bytes") or 0) / GIB
    if ram >= 30 or (vram >= 6 and ram >= 7.5):
        return 2
    return 1 if ram >= 7.5 else 0


def starter(profile, small=False):
    index = 0 if small else recommended_index(profile)
    item = STARTERS[index]
    return {
        **item,
        "source": f"https://huggingface.co/{item['repo']}/tree/{item['revision']}",
        "name": item["repo"].split("/")[-1],
        "size_gb": round(item["size_bytes"] / 1e9, 2),
        "license": "Apache-2.0",
        "context": 4096,
    }
