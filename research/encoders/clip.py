"""Full-precision, projected CLIP features from a local checkpoint."""

import numpy as np
import torch

from research.encoders.assets import MODEL_DIR, require_assets

DIMENSION = 512


class BackendError(RuntimeError):
    pass


def select_device(requested):
    if requested == "auto":
        return "mps" if torch.backends.mps.is_available() else "cpu"
    if requested == "mps" and not torch.backends.mps.is_available():
        raise ValueError("MPS is unavailable in this process. Use --device cpu or auto.")
    return requested


def normalize(features):
    vectors = np.asarray(features, dtype=np.float32)
    norms = np.linalg.norm(vectors, axis=-1, keepdims=True)
    if not np.isfinite(norms).all() or np.any(norms == 0):
        raise ValueError("Expected finite, nonzero embeddings")
    return vectors / norms


class ClipEncoder:
    def __init__(self, device):
        require_assets()
        from transformers import CLIPImageProcessorPil, CLIPModel, CLIPTokenizer

        self.device = device
        self.processor = CLIPImageProcessorPil.from_pretrained(MODEL_DIR, local_files_only=True)
        self.tokenizer = CLIPTokenizer.from_pretrained(MODEL_DIR, local_files_only=True)
        self.model = CLIPModel.from_pretrained(
            MODEL_DIR, local_files_only=True, use_safetensors=False,
            dtype=torch.float32, attn_implementation="eager",
        ).eval()
        try:
            self.model.to(device)
        except (RuntimeError, NotImplementedError) as error:
            raise BackendError(f"{device} model transfer failed: {error}") from error

    @torch.inference_mode()
    def _encode(self, inputs, encoder):
        try:
            inputs = {key: value.to(self.device) for key, value in inputs.items()}
            features = encoder(**inputs).pooler_output.cpu().numpy()
        except (RuntimeError, NotImplementedError) as error:
            raise BackendError(f"{self.device} forward pass failed: {error}") from error
        if features.ndim != 2 or features.shape[1] != DIMENSION:
            raise ValueError(f"Expected projected {DIMENSION}-dimensional CLIP features")
        return normalize(features)

    def images(self, images):
        inputs = self.processor(images=images, return_tensors="pt")
        return self._encode(inputs, self.model.get_image_features)

    def text(self, query):
        inputs = self.tokenizer(
            query, max_length=self.model.config.text_config.max_position_embeddings,
            truncation=True, return_tensors="pt",
        )
        return self._encode(inputs, self.model.get_text_features)[0]
