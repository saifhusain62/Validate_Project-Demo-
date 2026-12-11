"""
Document risk indicators.

IMPORTANT: Nothing here decides whether a certificate is genuine or forged.
Every function returns *indicators* with a score contribution. The API stores
them as checks with source=AI_INDICATOR; humans and the issuer decide.
"""
from __future__ import annotations

import io
from dataclasses import dataclass, field

import cv2
import numpy as np
from PIL import Image, ExifTags

MODEL_VERSION = "baseline-cv-0.2.0"


@dataclass
class Indicator:
    check: str
    score: int  # 0-100 contribution, higher = more suspicious
    flags: list[str] = field(default_factory=list)
    details: dict = field(default_factory=dict)


def load_image(data: bytes) -> np.ndarray:
    if data.lstrip().startswith(b"%PDF"):
        import pypdfium2 as pdfium  # noqa: PLC0415

        doc = pdfium.PdfDocument(data)
        if len(doc) == 0:
            raise ValueError("Empty PDF")
        pil_img = doc[0].render(scale=2.0).to_pil().convert("RGB")
        return cv2.cvtColor(np.array(pil_img), cv2.COLOR_RGB2BGR)
    arr = np.frombuffer(data, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError("Unsupported or corrupt image")
    return img


def error_level_analysis(img: np.ndarray, quality: int = 90) -> Indicator:
    """Re-compress and diff. Edited regions often re-compress differently."""
    ok, enc = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, quality])
    recompressed = cv2.imdecode(enc, cv2.IMREAD_COLOR)
    diff = cv2.absdiff(img, recompressed)
    gray = cv2.cvtColor(diff, cv2.COLOR_BGR2GRAY)
    mean, p99 = float(gray.mean()), float(np.percentile(gray, 99.5))
    # Hotspot ratio: local error far above the document's own baseline
    ratio = p99 / (mean + 1e-6)
    score = int(max(0, min(100, (ratio - 8) * 6)))
    flags = ["ELA_HOTSPOT"] if score >= 50 else []
    return Indicator("IMAGE_TAMPERING", score, ["edited_text"] if flags else [], {"ela_mean": round(mean, 3), "ela_p995": round(p99, 3)})


def copy_move_hint(img: np.ndarray) -> Indicator:
    """ORB keypoints matched against themselves — repeated patches suggest cloning."""
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    orb = cv2.ORB_create(nfeatures=1500)
    kps, des = orb.detectAndCompute(gray, None)
    if des is None or len(kps) < 20:
        return Indicator("IMAGE_TAMPERING", 0, [], {"keypoints": len(kps) if kps else 0})
    matcher = cv2.BFMatcher(cv2.NORM_HAMMING)
    matches = matcher.knnMatch(des, des, k=3)
    suspicious = 0
    for m in matches:
        for cand in m[1:]:
            p1, p2 = kps[cand.queryIdx].pt, kps[cand.trainIdx].pt
            if cand.distance < 8 and np.hypot(p1[0] - p2[0], p1[1] - p2[1]) > 40:
                suspicious += 1
    score = int(min(100, suspicious * 2))
    return Indicator("IMAGE_TAMPERING", score, ["seal_or_signature_reuse"] if score >= 40 else [], {"clone_pairs": suspicious})


def metadata_check(data: bytes) -> Indicator:
    flags: list[str] = []
    details: dict = {}
    try:
        im = Image.open(io.BytesIO(data))
        exif = im.getexif()
        tags = {ExifTags.TAGS.get(k, str(k)): str(v) for k, v in exif.items()}
        software = tags.get("Software", "")
        details["software"] = software[:80]
        if any(s in software.lower() for s in ("photoshop", "gimp", "canva", "pixlr", "picsart")):
            flags.append("metadata_anomaly")
    except Exception:  # noqa: BLE001 - metadata is best-effort
        details["error"] = "unreadable"
    return Indicator("METADATA_ANALYSIS", 60 if flags else 0, flags, details)


def perceptual_hash(img: np.ndarray) -> str:
    """64-bit DCT pHash for near-duplicate detection across submissions."""
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    small = cv2.resize(gray, (32, 32), interpolation=cv2.INTER_AREA).astype(np.float32)
    dct = cv2.dct(small)[:8, :8]
    med = np.median(dct[1:].flatten())
    bits = (dct > med).flatten()
    return "".join("1" if b else "0" for b in bits)


def hamming(a: str, b: str) -> int:
    return sum(x != y for x, y in zip(a, b))


def aggregate(indicators: list[Indicator]) -> int:
    """Noisy-OR style combination so one strong signal dominates but many weak ones add up."""
    p = 1.0
    for i in indicators:
        p *= 1 - i.score / 100
    return int(round((1 - p) * 100))


def image_quality(img: np.ndarray) -> str:
    """Low quality → the employee is asked to re-upload instead of the check failing (build plan M4)."""
    h, w = img.shape[:2]
    sharpness = cv2.Laplacian(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY), cv2.CV_64F).var()
    return "low" if min(h, w) < 500 or sharpness < 30 else "ok"


def ocr_check(img: np.ndarray) -> Indicator:
    """Best-effort Tesseract OCR: flags readable images with no extractable text."""
    try:
        import pytesseract  # noqa: PLC0415

        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        text = " ".join(pytesseract.image_to_string(gray).split())
    except Exception:  # noqa: BLE001 - tesseract optional outside Docker
        return Indicator("OCR_EXTRACTION", 0, [], {"ocr": "unavailable"})
    flags = ["unreadable_text"] if len(text) < 15 else []
    return Indicator("OCR_EXTRACTION", 35 if flags else 0, flags, {"ocr_chars": len(text), "ocr_preview": text[:160]})


def analyze_image_bytes(data: bytes) -> dict:
    img = load_image(data)
    quality = image_quality(img)
    if quality == "low":
        return {"score": 0, "flags": ["low_image_quality"], "quality": "low", "model_version": MODEL_VERSION}
    inds = [error_level_analysis(img), copy_move_hint(img), metadata_check(data), ocr_check(img)]
    flags = sorted({f for i in inds for f in i.flags})
    return {
        "score": aggregate(inds),
        "flags": flags,
        "quality": quality,
        "model_version": MODEL_VERSION,
        "perceptual_hash": perceptual_hash(img),
        "indicators": [i.__dict__ for i in inds],
    }
