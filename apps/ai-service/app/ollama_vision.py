"""
Local Ollama Vision LLM risk-indicator analyser.

Calls a local Ollama instance (e.g. qwen3-vl:4b) and combines its visual
document-risk indicators with the OpenCV baseline indicators. Never emits
pass/fail verdicts; only numeric risk scores (0-100) and indicator flags.
"""
from __future__ import annotations

import base64
import json
import os
from urllib.error import URLError
from urllib.request import Request, urlopen

import cv2

from .analysis import Indicator, aggregate, analyze_image_bytes, load_image

ALLOWED_FLAGS = {
    "edited_text",
    "font_mismatch",
    "seal_or_signature_reuse",
    "layout_inconsistency",
    "date_or_id_anomaly",
    "unreadable_text",
    "low_image_quality",
    "metadata_anomaly",
}

PROMPT = (
    "You are a document forensics risk-indicator assistant inspecting an uploaded certificate image. "
    "Do NOT declare whether the document is genuine, authentic, or forged. "
    "Inspect for visual risk indicators: edited or overlaid text, mismatched fonts, duplicated seals/signatures, "
    "layout misalignment, inconsistent dates or IDs, or unreadable/blurry text. "
    "Return ONLY valid JSON with keys: "
    '{"risk_score": <integer 0-100 where 0 is no visual risk and 100 is high visual risk>, '
    '"flags": <array of strings chosen ONLY from: '
    '"edited_text", "font_mismatch", "seal_or_signature_reuse", "layout_inconsistency", '
    '"date_or_id_anomaly", "unreadable_text", "low_image_quality">, '
    '"quality": <"ok" or "low">}.'
)


def _encode_image_b64(data: bytes, max_dim: int = 1280) -> str:
    img = load_image(data)
    h, w = img.shape[:2]
    scale = min(1.0, max_dim / max(h, w))
    if scale < 1.0:
        img = cv2.resize(img, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)
    ok, enc = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 85])
    if not ok:
        raise ValueError("Failed to encode image for Ollama")
    return base64.b64encode(enc.tobytes()).decode("ascii")


def _call_ollama(image_b64: str, base_url: str, model: str, timeout: int = 60) -> dict:
    payload = json.dumps(
        {
            "model": model,
            "stream": False,
            "format": "json",
            "options": {"temperature": 0.1},
            "messages": [{"role": "user", "content": PROMPT, "images": [image_b64]}],
        }
    ).encode("utf-8")
    req = Request(
        f"{base_url.rstrip('/')}/api/chat",
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urlopen(req, timeout=timeout) as resp:  # noqa: S310 - local Ollama URL from config
        body = json.loads(resp.read().decode("utf-8"))
    content = body.get("message", {}).get("content", "{}")
    return json.loads(content)


def analyze_with_ollama(data: bytes) -> dict:
    """Run OpenCV baseline first; if quality is ok, combine with local Ollama Vision."""
    baseline = analyze_image_bytes(data)
    if baseline["quality"] == "low":
        return {**baseline, "is_mock": False}

    base_url = os.environ.get("OLLAMA_BASE_URL", "http://host.docker.internal:11434")
    model = os.environ.get("OLLAMA_MODEL", "qwen3-vl:4b")
    timeout = int(os.environ.get("OLLAMA_TIMEOUT_SEC", "60"))

    try:
        raw = _call_ollama(_encode_image_b64(data), base_url=base_url, model=model, timeout=timeout)
        score = int(max(0, min(100, int(raw.get("risk_score", 0)))))
        flags = sorted({str(f) for f in raw.get("flags", []) if str(f) in ALLOWED_FLAGS})
        quality = "low" if raw.get("quality") == "low" or "low_image_quality" in flags else "ok"
    except (URLError, TimeoutError, ValueError, TypeError, json.JSONDecodeError):
        return {
            "score": baseline["score"],
            "flags": baseline["flags"],
            "quality": baseline["quality"],
            "model_version": f"{baseline['model_version']}+ollama-fallback",
            "is_mock": False,
        }

    combined_score = aggregate([Indicator("BASELINE", baseline["score"]), Indicator("OLLAMA_VISION", score)])
    combined_flags = sorted(set(baseline["flags"]) | set(flags))
    return {
        "score": combined_score,
        "flags": combined_flags,
        "quality": quality,
        "model_version": f"ollama/{model}",
        "is_mock": False,
    }
