import os

import cv2
import numpy as np
from fastapi.testclient import TestClient

os.environ["AI_SERVICE_TOKEN"] = "test-token"
from app.analysis import Indicator, aggregate, analyze_image_bytes, hamming, perceptual_hash  # noqa: E402
from app.main import app  # noqa: E402

AUTH = {"Authorization": "Bearer test-token"}


def make_cert(seed: int = 0) -> np.ndarray:
    img = np.full((600, 850, 3), 245, np.uint8)
    cv2.rectangle(img, (20, 20), (830, 580), (40, 60, 120), 4)
    cv2.putText(img, "BOARD OF EDUCATION", (180, 110), cv2.FONT_HERSHEY_SIMPLEX, 1.2, (20, 20, 20), 2)
    cv2.putText(img, f"Roll: 12345{seed}  GPA: 5.00", (200, 300), cv2.FONT_HERSHEY_SIMPLEX, 1, (20, 20, 20), 2)
    return img


def png(img: np.ndarray) -> bytes:
    return cv2.imencode(".png", img)[1].tobytes()


def test_baseline_returns_score_and_flags_only():
    out = analyze_image_bytes(png(make_cert()))
    assert 0 <= out["score"] <= 100
    assert out["quality"] == "ok"
    for banned in ("genuine", "forged", "authentic", "verdict"):
        assert banned not in str(out).lower()


def test_low_quality_asks_for_reupload():
    tiny = cv2.resize(make_cert(), (200, 140))
    out = analyze_image_bytes(png(tiny))
    assert out["quality"] == "low" and out["flags"] == ["low_image_quality"]


def test_phash_near_duplicate():
    a, b = perceptual_hash(make_cert(1)), perceptual_hash(make_cert(1))
    assert hamming(a, b) == 0 and len(a) == 64


def test_aggregate_noisy_or():
    assert aggregate([Indicator("X", 0)]) == 0
    assert aggregate([Indicator("X", 50), Indicator("Y", 50)]) == 75


def test_analyse_contract_and_auth():
    c = TestClient(app)
    assert c.post("/analyse", json={"storage_key": "a"}).status_code == 401
    r = c.post("/analyse", headers=AUTH, json={"storage_key": "docs/forged.png"})
    assert r.status_code == 200
    body = r.json()
    assert set(body) >= {"score", "flags", "model_version"} and body["is_mock"] is True
    assert c.post("/analyse", headers=AUTH, json={"storage_key": "docs/blurry.png"}).json()["quality"] == "low"


def test_ssrf_guard(monkeypatch):
    import app.main as m
    monkeypatch.setattr(m, "MODE", "baseline")
    c = TestClient(app)
    r = c.post("/analyse", headers=AUTH, json={"storage_key": "k", "file_url": "http://169.254.169.254/latest/meta-data"})
    assert r.status_code == 400


def test_ollama_mode_combines_and_sanitizes(monkeypatch):
    import app.ollama_vision as ov

    monkeypatch.setattr(
        ov,
        "_call_ollama",
        lambda *_a, **_kw: {"risk_score": 45, "flags": ["font_mismatch", "genuine_verdict_banned"], "quality": "ok"},
    )
    out = ov.analyze_with_ollama(png(make_cert()))
    assert 45 <= out["score"] <= 100
    assert "font_mismatch" in out["flags"]
    assert "genuine_verdict_banned" not in out["flags"]
    assert out["is_mock"] is False
    for banned in ("genuine", "forged", "authentic", "verdict"):
        assert banned not in str(out).lower()
