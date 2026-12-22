
import base64
import binascii
import json
import os
import subprocess
import tempfile
import threading
import time

import numpy as np
import sherpa_onnx
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODEL_PATH = os.environ.get("MODEL_PATH", os.path.join(BASE, "models", "wespeaker_en_voxceleb_resnet34_LM.onnx"))
VAD_PATH = os.environ.get("VAD_PATH", os.path.join(BASE, "models", "silero_vad.onnx"))
VOICEPRINTS_PATH = os.environ.get("VOICEPRINTS_PATH", os.path.join(BASE, "voiceprints.json"))
MODEL_NAME = os.path.basename(MODEL_PATH)

MAX_BYTES = 15 * 1024 * 1024          # audio payload limit
MAX_SECONDS = 90                       # only the first 90 s are analysed
MIN_SPEECH_SECONDS = 1.5               # below this, no reliable voiceprint
SR = 16000

# Confidence thresholds (cosine similarity), tuned on held-out ayahs.
T_HIGH = 0.68
T_MEDIUM = 0.52
T_LOW = 0.42
MARGIN_HIGH = 0.06                     # top1 - top2 needed for "high"

app = FastAPI(title="Tafsir reciter identification", docs_url=None, redoc_url=None)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)

_lock = threading.Lock()
_extractor = sherpa_onnx.SpeakerEmbeddingExtractor(
    sherpa_onnx.SpeakerEmbeddingExtractorConfig(model=MODEL_PATH, num_threads=1, provider="cpu")
)
_vad_cfg = sherpa_onnx.VadModelConfig()
_vad_cfg.silero_vad.model = VAD_PATH
_vad_cfg.silero_vad.threshold = 0.5
_vad_cfg.silero_vad.min_silence_duration = 0.25
_vad_cfg.silero_vad.min_speech_duration = 0.25
_vad_cfg.sample_rate = SR

with open(VOICEPRINTS_PATH, encoding="utf-8") as fh:
    _vp = json.load(fh)
NAMES = [r["name"] for r in _vp["reciters"]]
IDS = [r["id"] for r in _vp["reciters"]]
MATRIX = np.array([r["embedding"] for r in _vp["reciters"]], dtype=np.float32)
MATRIX /= np.linalg.norm(MATRIX, axis=1, keepdims=True) + 1e-9


def decode_audio(data: bytes) -> np.ndarray:
    """Decode any container (webm/opus, mp4/aac, m4a, mp3, ogg, wav, ...) to 16 kHz mono float32.

    Uses a temp file because non-fragmented MP4/M4A (moov atom at the end) is not
    decodable from a non-seekable pipe.
    """
    fd, path = tempfile.mkstemp(prefix="rec_")
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
        cmd = [
            "ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error",
            "-i", path, "-vn", "-ac", "1", "-ar", str(SR),
            "-t", str(MAX_SECONDS), "-f", "f32le", "pipe:1",
        ]
        p = subprocess.run(cmd, capture_output=True, timeout=45)
    finally:
        try:
            os.remove(path)
        except OSError:
            pass
    if not p.stdout:
        raise ValueError("unsupported or corrupt audio")
    return np.frombuffer(p.stdout, dtype=np.float32).copy()


def speech_only(x: np.ndarray) -> np.ndarray:
    """Keep only speech segments (Silero VAD); drops silence, noise and music."""
    vad = sherpa_onnx.VoiceActivityDetector(_vad_cfg, buffer_size_in_seconds=MAX_SECONDS + 30)
    segs = []

    def drain():
        while not vad.empty():
            segs.append(np.array(vad.front.samples, dtype=np.float32))
            vad.pop()

    w = 512
    for i in range(0, len(x), w):
        vad.accept_waveform(x[i : i + w])
        drain()
    vad.flush()
    drain()
    return np.concatenate(segs) if segs else np.zeros(0, dtype=np.float32)


def _embed(x: np.ndarray) -> np.ndarray:
    s = _extractor.create_stream()
    s.accept_waveform(sample_rate=SR, waveform=x)
    s.input_finished()
    v = np.array(_extractor.compute(s), dtype=np.float32)
    return v / (np.linalg.norm(v) + 1e-9)


def embed_clip(x: np.ndarray, chunk_s: float = 10.0) -> np.ndarray:
    n = int(chunk_s * SR)
    chunks = [x[i : i + n] for i in range(0, len(x), n)]
    if len(chunks) > 1 and len(chunks[-1]) < 3 * SR:
        chunks[-2] = np.concatenate([chunks[-2], chunks[-1]])
        chunks.pop()
    with _lock:
        embs = [_embed(c) for c in chunks[:8]]
    v = np.mean(embs, axis=0)
    return v / (np.linalg.norm(v) + 1e-9)


def unknown(reason: str, duration: float | None = None):
    return {
        "ok": True,
        "reciter": {"name": None, "confidence": "unknown", "score": 0.0, "alternatives": []},
        "reason": reason,
        **({"speechSeconds": round(duration, 2)} if duration is not None else {}),
    }


def identify_bytes(data: bytes) -> dict:
    t0 = time.time()
    x = decode_audio(data)
    x = speech_only(x)
    dur = len(x) / SR
    if dur < MIN_SPEECH_SECONDS:
        return unknown("not enough speech", dur)
    v = embed_clip(x)
    scores = MATRIX @ v
    order = np.argsort(-scores)
    s1, s2 = float(scores[order[0]]), float(scores[order[1]])
    margin = s1 - s2
    if s1 >= T_HIGH and margin >= MARGIN_HIGH:
        conf = "high"
    elif s1 >= T_MEDIUM:
        conf = "medium"
    elif s1 >= T_LOW:
        conf = "low"
    else:
        res = unknown("no confident match", dur)
        res["reciter"]["score"] = round(s1, 4)
        res["reciter"]["alternatives"] = [NAMES[i] for i in order[:3]]
        return res
    if dur < 3.0 and conf == "high":
        conf = "medium"
    return {
        "ok": True,
        "reciter": {
            "name": NAMES[order[0]],
            "id": IDS[order[0]],
            "confidence": conf,
            "score": round(s1, 4),
            "alternatives": [NAMES[i] for i in order[1:4]],
        },
        "speechSeconds": round(dur, 2),
        "ms": int((time.time() - t0) * 1000),
    }


@app.get("/health")
def health():
    return {"ok": True, "reciters": len(NAMES), "model": MODEL_NAME}


@app.get("/")
def root():
    return {"ok": True, "service": "tafsir-reciter-id", "endpoints": ["/health", "/identify"]}


async def _read_payload(request: Request) -> bytes:
    ctype = request.headers.get("content-type", "")
    if ctype.startswith("multipart/form-data"):
        form = await request.form()
        f = form.get("file") or form.get("audio")
        if f is None or not hasattr(f, "read"):
            raise ValueError("missing file field")
        return await f.read()
    if ctype.startswith("application/json") or not ctype:
        body = await request.json()
        if not isinstance(body, dict):
            raise ValueError("invalid JSON body")
        b64 = body.get("audioBase64") or body.get("audio") or ""
        if not isinstance(b64, str) or not b64:
            raise ValueError("missing audioBase64")
        if b64.lstrip().startswith("data:") and "," in b64[:100]:
            b64 = b64.split(",", 1)[1]
        try:
            return base64.b64decode(b64, validate=False)
        except (binascii.Error, ValueError):
            raise ValueError("invalid base64")
    return await request.body()


@app.post("/identify")
async def identify(request: Request):
    try:
        data = await _read_payload(request)
    except ValueError as e:
        return JSONResponse({"ok": False, "error": str(e)}, status_code=400)
    except Exception:
        return JSONResponse({"ok": False, "error": "invalid request body"}, status_code=400)
    if not data:
        return JSONResponse({"ok": False, "error": "empty audio"}, status_code=400)
    if len(data) > MAX_BYTES:
        return JSONResponse({"ok": False, "error": "audio too large (max 15 MB)"}, status_code=413)
    try:
        from starlette.concurrency import run_in_threadpool
        return await run_in_threadpool(identify_bytes, data)
    except subprocess.TimeoutExpired:
        return JSONResponse({"ok": False, "error": "audio decoding timed out"}, status_code=422)
    except ValueError as e:
        return JSONResponse({"ok": False, "error": str(e)}, status_code=422)
    except Exception:
        return JSONResponse({"ok": False, "error": "identification failed"}, status_code=500)
