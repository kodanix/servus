"""Pinned official starter files. Sizes are publisher-reported bytes, not guesses."""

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


def starter(profile, small=False):
    original = profile["starter"]["repo"]
    index = 0 if small else 2 if "4B" in original else 1 if "1.7B" in original else 0
    item = STARTERS[index]
    return {
        **item,
        "source": f"https://huggingface.co/{item['repo']}/tree/{item['revision']}",
        "name": item["repo"].split("/")[-1],
        "size_gb": round(item["size_bytes"] / 1e9, 2),
        "license": "Apache-2.0",
        "context": 4096,
    }
