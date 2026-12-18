from __future__ import annotations

import re
import threading
from pathlib import Path

import cv2
import numpy as np

try:
    import Vision  # type: ignore[import-not-found]
    from Foundation import NSURL  # type: ignore[import-not-found]

    _VISION_AVAILABLE = True
except Exception:
    _VISION_AVAILABLE = False

try:
    from rapidocr_onnxruntime import RapidOCR  # type: ignore[import-not-found]

    _RAPIDOCR_AVAILABLE = True
except Exception:
    RapidOCR = None  # type: ignore[assignment]
    _RAPIDOCR_AVAILABLE = False

_rapid_ocr_lock = threading.Lock()
_rapid_ocr_instance: object | None = None

BLUR_THRESHOLD = 75.0
_WHATSAPP_IMG_RE = re.compile(
    r"(^|[-_])wa\d{3,}|^(img|vid|aud|ptt)-\d{8}-wa\d+",
    re.IGNORECASE,
)


def is_whatsapp_candidate(photo: dict) -> bool:
    """Detect images saved from WhatsApp via filename, path, or EXIF software."""
    fname = str(photo.get("filename") or "").strip()
    lower_name = fname.lower()
    if _WHATSAPP_IMG_RE.match(lower_name) or "whatsapp" in lower_name:
        return True

    path_lower = str(photo.get("path") or "").lower().replace("\\", "/")
    if "/whatsapp" in path_lower:
        return True

    software = str(photo.get("software") or "").lower()
    if "whatsapp" in software:
        return True

    return False


def is_screenshot_candidate(photo: dict) -> bool:
    """Detect screenshots from filename, EXIF software tag, or camera-less PNG."""
    fname = str(photo.get("filename") or "").lower()
    if (
        fname.startswith("screenshot")
        or fname.startswith("screen shot")
        or "screenshot" in fname
    ):
        return True

    software = str(photo.get("software") or "").lower()
    if "screenshot" in software or "screencapture" in software:
        return True

    fmt = str(photo.get("format") or "").lower()
    ext = Path(fname).suffix.lower()
    has_camera = bool(photo.get("camera_make") or photo.get("camera_model"))
    w = int(photo.get("width") or 0)
    h = int(photo.get("height") or 0)
    if (ext == ".png" or fmt == "png") and not has_camera and w >= 300 and h >= 300:
        return True

    return False


def compute_image_blur_score(image_path: Path) -> float | None:
    """Compute patch-aware Laplacian variance blur score on a normalized 480px grayscale image."""
    if not image_path.exists() or not image_path.is_file():
        return None
    img = cv2.imread(str(image_path), cv2.IMREAD_GRAYSCALE)
    if img is None or img.size == 0:
        return None
    h, w = img.shape[:2]
    long_edge = max(h, w)
    if long_edge > 480:
        scale = 480.0 / float(long_edge)
        img = cv2.resize(
            img,
            (max(1, int(w * scale)), max(1, int(h * scale))),
            interpolation=cv2.INTER_AREA,
        )
        h, w = img.shape[:2]
    # Evaluate 3x3 patches so sharp subjects with bokeh aren't misflagged as blurry
    if h >= 90 and w >= 90:
        patch_scores: list[float] = []
        sh, sw = h // 3, w // 3
        for r in range(3):
            for c in range(3):
                patch = img[r * sh : (r + 1) * sh, c * sw : (c + 1) * sw]
                patch_scores.append(float(cv2.Laplacian(patch, cv2.CV_64F).var()))
        patch_scores.sort(reverse=True)
        return round(float(np.mean(patch_scores[:2])), 3)
    return round(float(cv2.Laplacian(img, cv2.CV_64F).var()), 3)


def extract_text_macos_vision(image_path: Path) -> tuple[str, float]:
    """Run local macOS Vision VNRecognizeTextRequest OCR on an image file."""
    if not _VISION_AVAILABLE or not image_path.exists() or not image_path.is_file():
        return "", 0.0
    try:
        url = NSURL.fileURLWithPath_(str(image_path))
        handler = Vision.VNImageRequestHandler.alloc().initWithURL_options_(url, None)
        request = Vision.VNRecognizeTextRequest.alloc().init()
        request.setRecognitionLevel_(Vision.VNRequestTextRecognitionLevelAccurate)
        request.setUsesLanguageCorrection_(True)
        success, _ = handler.performRequests_error_([request], None)
        if not success:
            return "", 0.0
        results = request.results() or []
        lines: list[str] = []
        confs: list[float] = []
        for obs in results:
            top = obs.topCandidates_(1)
            if top and len(top) > 0:
                cand = top[0]
                text = str(cand.string() or "").strip()
                if text:
                    lines.append(text)
                    confs.append(float(cand.confidence()))
        if not lines:
            return "", 0.0
        avg_conf = sum(confs) / max(len(confs), 1)
        return "\n".join(lines), round(avg_conf, 4)
    except Exception:
        return "", 0.0


def _get_rapid_ocr():
    global _rapid_ocr_instance
    if not _RAPIDOCR_AVAILABLE or RapidOCR is None:
        return None
    if _rapid_ocr_instance is not None:
        return _rapid_ocr_instance
    with _rapid_ocr_lock:
        if _rapid_ocr_instance is None:
            _rapid_ocr_instance = RapidOCR()
    return _rapid_ocr_instance


def extract_text_rapidocr(image_path: Path) -> tuple[str, float]:
    """Run local RapidOCR (ONNX Runtime) text extraction on Windows/Linux."""
    if not _RAPIDOCR_AVAILABLE or not image_path.exists() or not image_path.is_file():
        return "", 0.0
    try:
        engine = _get_rapid_ocr()
        if engine is None:
            return "", 0.0
        result, _ = engine(str(image_path))
        if not result:
            return "", 0.0
        lines: list[str] = []
        confs: list[float] = []
        for item in result:
            if not item or len(item) < 3:
                continue
            text = str(item[1] or "").strip()
            score = float(item[2] or 0.0)
            if text:
                lines.append(text)
                confs.append(score)
        if not lines:
            return "", 0.0
        avg_conf = sum(confs) / max(len(confs), 1)
        return "\n".join(lines), round(avg_conf, 4)
    except Exception:
        return "", 0.0


def extract_text_local(image_path: Path) -> tuple[str, float]:
    """Extract text locally using Apple Vision (macOS) or RapidOCR (Windows/Linux)."""
    if _VISION_AVAILABLE:
        return extract_text_macos_vision(image_path)
    return extract_text_rapidocr(image_path)


def classify_photo_utility(
    photo: dict,
    image_path: Path | None,
    blur_threshold: float = BLUR_THRESHOLD,
) -> tuple[str | None, float | None, str, float]:
    """Classify a photo into whatsapp / screenshot / document / blurry and extract local OCR text."""
    blur_score = compute_image_blur_score(image_path) if image_path else None
    text, conf = extract_text_local(image_path) if image_path else ("", 0.0)

    if is_whatsapp_candidate(photo):
        return "whatsapp", blur_score, text, conf

    if is_screenshot_candidate(photo):
        return "screenshot", blur_score, text, conf

    stripped = text.strip()
    word_count = len(stripped.split())
    if len(stripped) >= 25 and word_count >= 5 and conf >= 0.45:
        return "document", blur_score, text, conf

    if blur_score is not None and blur_score < blur_threshold:
        return "blurry", blur_score, text, conf

    return None, blur_score, text, conf
