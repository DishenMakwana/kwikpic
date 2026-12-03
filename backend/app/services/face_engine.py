from dataclasses import dataclass
from pathlib import Path
import shutil
import threading

import numpy as np
import onnxruntime as ort
from insightface.app import FaceAnalysis


@dataclass(frozen=True)
class DetectedFace:
    """Single detected face with bounding box, confidence, and normalized 512-D embedding."""

    bbox: list[float]
    det_score: float
    embedding: np.ndarray


def _bbox_iou(a: list[float], b: list[float]) -> float:
    x1 = max(a[0], b[0])
    y1 = max(a[1], b[1])
    x2 = min(a[2], b[2])
    y2 = min(a[3], b[3])
    inter_w = max(0.0, x2 - x1)
    inter_h = max(0.0, y2 - y1)
    inter = inter_w * inter_h
    if inter <= 0.0:
        return 0.0
    area_a = max(0.0, a[2] - a[0]) * max(0.0, a[3] - a[1])
    area_b = max(0.0, b[2] - b[0]) * max(0.0, b[3] - b[1])
    union = area_a + area_b - inter
    return inter / union if union > 0.0 else 0.0


def _deduplicate_faces(
    faces: list[DetectedFace],
    iou_threshold: float = 0.45,
) -> list[DetectedFace]:
    ordered = sorted(faces, key=lambda f: f.det_score, reverse=True)
    kept: list[DetectedFace] = []
    for candidate in ordered:
        if any(_bbox_iou(candidate.bbox, prev.bbox) > iou_threshold for prev in kept):
            continue
        kept.append(candidate)
    return kept


class FaceEngine:
    """InsightFace wrapper configured for Apple Silicon CoreML with CPU fallback."""

    def __init__(
        self,
        model_name: str = "antelopev2",
        det_size: tuple[int, int] = (1600, 1600),
        det_thresh: float = 0.35,
        tiled_detection: bool = True,
    ) -> None:
        self.model_name = model_name
        self.det_size = det_size
        self.det_thresh = det_thresh
        self.tiled_detection = tiled_detection
        available = ort.get_available_providers()
        preferred = ["CoreMLExecutionProvider", "CPUExecutionProvider"]
        self.providers = [p for p in preferred if p in available] or ["CPUExecutionProvider"]
        self._app: FaceAnalysis | None = None
        self._load_lock = threading.Lock()

    def _flatten_nested_model_dir(self) -> None:
        """Fix InsightFace zip packs (like antelopev2) that extract into <model>/<model>/*.onnx."""
        model_dir = Path.home() / ".insightface" / "models" / self.model_name
        nested = model_dir / self.model_name
        if nested.is_dir() and not any(model_dir.glob("*.onnx")):
            for item in nested.iterdir():
                dest = model_dir / item.name
                if not dest.exists():
                    shutil.move(str(item), str(dest))
            if not any(nested.iterdir()):
                nested.rmdir()

    def load(self) -> None:
        """Initialize the InsightFace model pipeline if not already loaded."""
        if self._app is not None:
            return
        with self._load_lock:
            if self._app is not None:
                return
            self._flatten_nested_model_dir()
            try:
                app = FaceAnalysis(name=self.model_name, providers=self.providers)
            except AssertionError:
                self._flatten_nested_model_dir()
                app = FaceAnalysis(name=self.model_name, providers=self.providers)
            app.prepare(
                ctx_id=0,
                det_size=self.det_size,
                det_thresh=self.det_thresh,
            )
            self._app = app

    def _extract_raw(self, image_bgr: np.ndarray) -> list[DetectedFace]:
        self.load()
        assert self._app is not None
        raw_faces = self._app.get(image_bgr)
        results: list[DetectedFace] = []
        for face in raw_faces:
            emb = np.asarray(face.normed_embedding, dtype=np.float32)
            norm = float(np.linalg.norm(emb))
            if norm > 0:
                emb = emb / norm
            bbox = [float(round(v, 2)) for v in face.bbox.tolist()]
            results.append(
                DetectedFace(
                    bbox=bbox,
                    det_score=float(round(float(face.det_score), 4)),
                    embedding=emb,
                )
            )
        return results

    def extract_faces(self, image_bgr: np.ndarray) -> list[DetectedFace]:
        """Detect faces (with 2x2 overlapping tiles on high-res images) and return 512-D embeddings."""
        all_faces = self._extract_raw(image_bgr)
        h, w = image_bgr.shape[:2]

        if self.tiled_detection and max(h, w) >= 2000:
            x_mid = w // 2
            y_mid = h // 2
            pad_x = int(w * 0.075)
            pad_y = int(h * 0.075)
            tiles = [
                (0, 0, min(w, x_mid + pad_x), min(h, y_mid + pad_y)),
                (max(0, x_mid - pad_x), 0, w, min(h, y_mid + pad_y)),
                (0, max(0, y_mid - pad_y), min(w, x_mid + pad_x), h),
                (max(0, x_mid - pad_x), max(0, y_mid - pad_y), w, h),
            ]
            for tx1, ty1, tx2, ty2 in tiles:
                crop = image_bgr[ty1:ty2, tx1:tx2]
                if crop.size == 0:
                    continue
                for f in self._extract_raw(crop):
                    x1, y1, x2, y2 = f.bbox
                    all_faces.append(
                        DetectedFace(
                            bbox=[
                                round(x1 + tx1, 2),
                                round(y1 + ty1, 2),
                                round(x2 + tx1, 2),
                                round(y2 + ty1, 2),
                            ],
                            det_score=f.det_score,
                            embedding=f.embedding,
                        )
                    )
            return _deduplicate_faces(all_faces, iou_threshold=0.45)

        all_faces.sort(key=lambda f: f.det_score, reverse=True)
        return all_faces

    @staticmethod
    def cosine_similarities(query_embedding: np.ndarray, matrix: np.ndarray) -> np.ndarray:
        """Compute vectorized cosine similarity between a normalized query and (N, D) matrix."""
        if matrix.shape[0] == 0:
            return np.empty((0,), dtype=np.float32)
        q = np.asarray(query_embedding, dtype=np.float32)
        q_norm = float(np.linalg.norm(q))
        if q_norm > 0:
            q = q / q_norm
        return matrix @ q
