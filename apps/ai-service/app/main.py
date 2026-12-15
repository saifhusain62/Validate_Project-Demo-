"""
Validate AI service — internal only.

Build plan rules: no internet access, no database access. It receives a
short-lived signed file URL (internal object storage) and returns
{score, flags[], model_version}. It never declares a certificate genuine or
forged: the score is a risk indicator that routes a case to human review.

AI_MODE:
  mock      deterministic results for local development (default)
  baseline  OpenCV indicators in app/analysis.py (fallback / comparison)
  ollama    Local Ollama Vision LLM + OpenCV baseline indicators
  relyn     Relyn's existing model — plug it in app/relyn_model.py (open question 3)
"""
import hashlib
import hmac
import os
from urllib.parse import urlparse
from urllib.request import Request, urlopen

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from .analysis import analyze_image_bytes
from .ollama_vision import analyze_with_ollama

MAX_BYTES = 10 * 1024 * 1024
MODE = os.environ.get("AI_MODE", "mock")
ALLOWED_HOSTS = {h.strip() for h in os.environ.get("AI_ALLOWED_FILE_HOSTS", "minio:9000,localhost:9000").split(",") if h.strip()}

app = FastAPI(title="Validate AI Service", docs_url=None, redoc_url=None, openapi_url=None)


class AnalyseRequest(BaseModel):
    storage_key: str = Field(min_length=1, max_length=512)
    file_url: str = Field(default="", max_length=4096)


def require_token(authorization: str = Header(default="")) -> None:
    """Only the worker may call this service (shared secret, constant-time compare)."""
    expected = os.environ.get("AI_SERVICE_TOKEN", "")
    if not expected or not hmac.compare_digest(authorization, f"Bearer {expected}"):
        raise HTTPException(status_code=401, detail="Unauthorized")


def fetch_file(url: str) -> bytes:
    parsed = urlparse(url)
    # SSRF guard: only the internal object store, never arbitrary hosts
    if parsed.scheme not in ("http", "https") or parsed.netloc not in ALLOWED_HOSTS:
        raise HTTPException(status_code=400, detail="File URL host not allowed")
    with urlopen(Request(url, method="GET"), timeout=20) as r:  # noqa: S310 - host allow-listed above
        data = r.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="File too large")
    return data


def mock_result(storage_key: str) -> dict:
    if "blurry" in storage_key:
        return {"score": 0, "flags": ["low_image_quality"], "quality": "low"}
    if "forged" in storage_key:
        return {"score": 92, "flags": ["edited_text", "font_mismatch"], "quality": "ok"}
    return {"score": hashlib.sha256(storage_key.encode()).digest()[0] % 30, "flags": [], "quality": "ok"}


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "mode": MODE}


@app.post("/analyse", dependencies=[Depends(require_token)])
def analyse(req: AnalyseRequest) -> dict:
    if MODE == "mock":
        return {**mock_result(req.storage_key), "model_version": "mock-0", "is_mock": True}
    if MODE == "baseline":
        try:
            out = analyze_image_bytes(fetch_file(req.file_url))
        except ValueError:
            return {"score": 0, "flags": ["low_image_quality"], "quality": "low", "model_version": "baseline", "is_mock": False}
        return {"score": out["score"], "flags": out["flags"], "quality": out["quality"], "model_version": out["model_version"], "is_mock": False}
    if MODE == "ollama":
        try:
            return analyze_with_ollama(fetch_file(req.file_url))
        except ValueError:
            return {"score": 0, "flags": ["low_image_quality"], "quality": "low", "model_version": "ollama", "is_mock": False}
    raise HTTPException(status_code=501, detail="Relyn model not wired yet (AI_MODE=relyn)")
