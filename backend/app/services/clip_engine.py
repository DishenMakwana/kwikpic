from __future__ import annotations

import threading
from pathlib import Path

import numpy as np
import onnxruntime as ort
from huggingface_hub import hf_hub_download
from PIL import Image
from tokenizers import Tokenizer

_CLIP_MEAN = np.array([0.48145466, 0.4578275, 0.40821073], dtype=np.float32)
_CLIP_STD = np.array([0.26862954, 0.26130258, 0.27577711], dtype=np.float32)
_CLIP_INPUT_SIZE = 224
_CLIP_MAX_TOKENS = 77


def _l2_normalize(vec: np.ndarray) -> np.ndarray:
    arr = np.asarray(vec, dtype=np.float32).reshape(-1)
    norm = float(np.linalg.norm(arr))
    if norm > 1e-12:
        arr = arr / norm
    return arr.astype(np.float32, copy=False)


def _preprocess_pil(image: Image.Image) -> np.ndarray:
    """Resize (shortest side 224), center-crop 224x224, and CLIP-normalize to NCHW float32."""
    rgb = image.convert("RGB")
    w, h = rgb.size
    if w <= 0 or h <= 0:
        raise ValueError("Image has zero dimension")
    if w < h:
        new_w = _CLIP_INPUT_SIZE
        new_h = max(_CLIP_INPUT_SIZE, int(round(h * (_CLIP_INPUT_SIZE / w))))
    else:
        new_h = _CLIP_INPUT_SIZE
        new_w = max(_CLIP_INPUT_SIZE, int(round(w * (_CLIP_INPUT_SIZE / h))))
    resized = rgb.resize((new_w, new_h), Image.Resampling.BICUBIC)
    left = (new_w - _CLIP_INPUT_SIZE) // 2
    top = (new_h - _CLIP_INPUT_SIZE) // 2
    cropped = resized.crop((left, top, left + _CLIP_INPUT_SIZE, top + _CLIP_INPUT_SIZE))
    arr = np.asarray(cropped, dtype=np.float32) / 255.0
    arr = (arr - _CLIP_MEAN) / _CLIP_STD
    chw = np.transpose(arr, (2, 0, 1))
    return np.expand_dims(chw, axis=0).astype(np.float32, copy=False)


class ClipEngine:
    """Local ONNX Runtime (CoreML + CPU) CLIP encoder for image & text semantic search."""

    def __init__(self, model_id: str, models_dir: Path) -> None:
        self.model_id = model_id
        self.model_dir = models_dir / model_id.replace("/", "--")
        self._lock = threading.Lock()
        self._vision_session: ort.InferenceSession | None = None
        self._text_session: ort.InferenceSession | None = None
        self._tokenizer: Tokenizer | None = None
        self._provider: str | None = None

    @property
    def is_loaded(self) -> bool:
        return (
            self._vision_session is not None
            and self._text_session is not None
            and self._tokenizer is not None
        )

    @property
    def is_available_locally(self) -> bool:
        if self.is_loaded:
            return True
        return (
            (self.model_dir / "onnx" / "vision_model.onnx").exists()
            and (self.model_dir / "onnx" / "text_model.onnx").exists()
            and (self.model_dir / "tokenizer.json").exists()
        )

    @property
    def provider(self) -> str:
        return self._provider or "unloaded"

    def ensure_loaded(self) -> None:
        if self.is_loaded:
            return
        with self._lock:
            if self.is_loaded:
                return
            self.model_dir.mkdir(parents=True, exist_ok=True)
            vision_path = hf_hub_download(
                repo_id=self.model_id,
                filename="onnx/vision_model.onnx",
                local_dir=str(self.model_dir),
            )
            text_path = hf_hub_download(
                repo_id=self.model_id,
                filename="onnx/text_model.onnx",
                local_dir=str(self.model_dir),
            )
            tokenizer_path = hf_hub_download(
                repo_id=self.model_id,
                filename="tokenizer.json",
                local_dir=str(self.model_dir),
            )

            available = ort.get_available_providers()
            providers = [
                p
                for p in ("CoreMLExecutionProvider", "CPUExecutionProvider")
                if p in available
            ] or ["CPUExecutionProvider"]

            sess_opts = ort.SessionOptions()
            sess_opts.graph_optimization_level = (
                ort.GraphOptimizationLevel.ORT_ENABLE_ALL
            )

            self._vision_session = ort.InferenceSession(
                vision_path, sess_options=sess_opts, providers=providers
            )
            self._text_session = ort.InferenceSession(
                text_path, sess_options=sess_opts, providers=providers
            )
            self._tokenizer = Tokenizer.from_file(tokenizer_path)
            self._tokenizer.enable_truncation(max_length=_CLIP_MAX_TOKENS)
            pad_id = self._tokenizer.token_to_id("<|endoftext|>")
            if pad_id is None:
                pad_id = 49407
            self._tokenizer.enable_padding(
                pad_id=pad_id, pad_token="<|endoftext|>", length=_CLIP_MAX_TOKENS
            )
            active = self._vision_session.get_providers()
            self._provider = active[0] if active else "CPUExecutionProvider"

    def encode_image(self, image: Image.Image) -> np.ndarray:
        self.ensure_loaded()
        assert self._vision_session is not None
        pixel_values = _preprocess_pil(image)
        input_name = self._vision_session.get_inputs()[0].name
        outputs = self._vision_session.run(None, {input_name: pixel_values})
        # Xenova CLIP vision_model outputs [image_embeds] or [last_hidden_state, pooler_output]
        embed = outputs[0]
        if embed.ndim == 3:
            embed = outputs[-1]
        return _l2_normalize(embed[0])

    def encode_text(self, query: str) -> np.ndarray:
        cleaned = query.strip()
        if not cleaned:
            raise ValueError("Search query cannot be empty")
        self.ensure_loaded()
        assert self._text_session is not None
        assert self._tokenizer is not None

        encoded = self._tokenizer.encode(cleaned)
        input_ids = np.array([encoded.ids], dtype=np.int64)
        attention_mask = np.array([encoded.attention_mask], dtype=np.int64)

        feed: dict[str, np.ndarray] = {}
        for inp in self._text_session.get_inputs():
            if "attention" in inp.name:
                feed[inp.name] = attention_mask
            else:
                feed[inp.name] = input_ids

        outputs = self._text_session.run(None, feed)
        embed = outputs[0]
        if embed.ndim == 3:
            embed = outputs[-1]
        return _l2_normalize(embed[0])
