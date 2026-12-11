"""Identity and local provisioning for a single approved checkpoint."""

import hashlib
import shutil
from pathlib import Path

MODEL_ID = "openai/clip-vit-base-patch32"
REVISION = "3d74acf9a28c67741b2f4f2ea7635f0aaf6f0268"
MODEL_DIR = Path(__file__).resolve().parents[2] / ".models" / REVISION
WEIGHTS = "pytorch_model.bin"
WEIGHT_SHA256 = "a63082132ba4f97a80bea76823f544493bffa8082296d62d71581a4feff1576f"
FILES = (
    "config.json",
    "preprocessor_config.json",
    "tokenizer.json",
    "tokenizer_config.json",
    "special_tokens_map.json",
    "vocab.json",
    "merges.txt",
    WEIGHTS,
)


def require_assets():
    missing = [name for name in FILES if not (MODEL_DIR / name).is_file()]
    if missing:
        raise ValueError(
            "Pinned CLIP assets are missing. With download approval, run "
            "python -m research.encoders.assets"
        )


def download():
    import os

    os.environ["HF_HUB_DISABLE_XET"] = "1"
    from huggingface_hub import hf_hub_download

    if not all((MODEL_DIR / name).is_file() for name in FILES):
        if shutil.disk_usage(MODEL_DIR.parent.parent).free < 1024**3:
            raise ValueError("Allow at least 1 GiB free on the project volume for model provisioning")
        for name in FILES:
            hf_hub_download(
                MODEL_ID, name, revision=REVISION, local_dir=MODEL_DIR,
                token=False,
            )
    with (MODEL_DIR / WEIGHTS).open("rb") as handle:
        if hashlib.file_digest(handle, "sha256").hexdigest() != WEIGHT_SHA256:
            raise ValueError("CLIP weight SHA-256 mismatch. Replace the invalid local checkpoint.")
    print(f"Verified pinned CLIP weights at {MODEL_DIR}")


if __name__ == "__main__":
    download()
