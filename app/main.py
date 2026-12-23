
import base64
import binascii
import json
import os
import subprocess
import logging
import sys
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
PROTOTYPES_PATH = os.environ.get("PROTOTYPES_PATH", os.path.join(BASE, "prototypes.json"))
VERSION = "2.0.0"
MODEL_NAME = os.path.basename(MODEL_PATH)

MAX_BYTES = 15 * 1024 * 1024          # audio payload limit
MAX_SECONDS = 90                       # only the first 90 s are analysed
MIN_SPEECH_SECONDS = 1.5               # below this, no reliable voiceprint
SR = 16000

# Scoring: z-normalised cosine to the original mean voiceprints, plus
# W_PROTO * z-normalised max cosine to per-condition enrollment prototypes
# (independent recordings, clean + speaker/mic simulations). The fused score of
# the whole clip is averaged with the mean fused score of 3 s sliding windows.
W_PROTO = 1.5
W_WINDOWS = 1.0
WIN_SECONDS = 3.0
WIN_HOP_SECONDS = 1.5
MAX_WINDOWS = 40

# Confidence levels on (fused margin top1-top2, raw cosine of the winner).
# Calibrated on enrollment/dev recordings held out by source recording, plus
# recordings of reciters outside the list. "high" requires a strong raw match.
HIGH_MARGIN, HIGH_RAW = 4.0, 0.80
MED_MARGIN, MED_RAW = 3.0, 0.65
LOW_MARGIN, LOW_RAW = 0.6, 0.35

log = logging.getLogger("reciter_id")
if not log.handlers:
    _h = logging.StreamHandler(sys.stdout)
    _h.setFormatter(logging.Formatter("%(message)s"))
    log.addHandler(_h)
    log.setLevel(logging.INFO)
    log.propagate = False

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

with open(PROTOTYPES_PATH, encoding="utf-8") as fh:
    _pt = json.load(fh)
PROTO = np.array([p["embedding"] for p in _pt["prototypes"]], dtype=np.float32)
PROTO /= np.linalg.norm(PROTO, axis=1, keepdims=True) + 1e-9
PROTO_OWNER = np.array([IDS.index(p["id"]) for p in _pt["prototypes"]])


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


def _znorm(s: np.ndarray) -> np.ndarray:
    return (s - s.mean()) / (s.std() + 1e-6)


def _raw_scores(v: np.ndarray):
    """Return (base cosine per reciter, best prototype cosine per reciter)."""
    base = MATRIX @ v
    ps = PROTO @ v
    proto = np.full(len(IDS), -1.0, dtype=np.float32)
    np.maximum.at(proto, PROTO_OWNER, ps)
    return base, proto


def _fused(v: np.ndarray) -> np.ndarray:
    base, proto = _raw_scores(v)
    return _znorm(base) + W_PROTO * _znorm(proto)


def window_embeddings(sp: np.ndarray) -> list:
    W, H = int(WIN_SECONDS * SR), int(WIN_HOP_SECONDS * SR)
    if len(sp) <= W:
        return []
    starts = list(range(0, len(sp) - W + 1, H))
    if (len(sp) - W) % H:
        starts.append(len(sp) - W)
    if len(starts) > MAX_WINDOWS:
        pick = np.linspace(0, len(starts) - 1, MAX_WINDOWS).round().astype(int)
        starts = [starts[i] for i in sorted(set(pick.tolist()))]
    with _lock:
        return [_embed(sp[s : s + W]) for s in starts]


def score_speech(sp: np.ndarray):
    """Fused score per reciter and raw similarities of the full speech clip."""
    full = embed_clip(sp)
    fused = _fused(full)
    wins = window_embeddings(sp)
    if wins and W_WINDOWS:
        fused = fused + W_WINDOWS * np.mean([_fused(w) for w in wins], axis=0)
    base, proto = _raw_scores(full)
    return fused, base, proto, len(wins)


def decide(fused: np.ndarray, base: np.ndarray, proto: np.ndarray, dur: float) -> dict:
    order = np.argsort(-fused)
    t1, t2 = int(order[0]), int(order[1])
    margin = float(fused[t1] - fused[t2])
    raw = float(max(base[t1], proto[t1]))
    if margin >= HIGH_MARGIN and raw >= HIGH_RAW:
        conf = "high"
    elif margin >= MED_MARGIN and raw >= MED_RAW:
        conf = "medium"
    elif margin >= LOW_MARGIN and raw >= LOW_RAW:
        conf = "low"
    else:
        conf = "unknown"
    if dur < 3.0 and conf == "high":
        conf = "medium"
    info = {
        "top": IDS[t1],
        "fused": round(float(fused[t1]), 3),
        "margin": round(margin, 3),
        "raw": round(raw, 4),
        "rawBase": round(float(base[t1]), 4),
        "rawProto": round(float(proto[t1]), 4),
        "runnerUp": IDS[t2],
    }
    if conf == "unknown":
        res = unknown("no confident match", dur)
        res["reciter"]["score"] = round(raw, 4)
        res["reciter"]["alternatives"] = [NAMES[i] for i in order[:3]]
        return res, info
    return {
        "ok": True,
        "reciter": {
            "name": NAMES[t1],
            "id": IDS[t1],
            "confidence": conf,
            "score": round(raw, 4),
            "margin": round(margin, 3),
            "alternatives": [NAMES[i] for i in order[1:4]],
        },
        "speechSeconds": round(dur, 2),
    }, info


def identify_bytes(data: bytes) -> dict:
    t0 = time.time()
    x = decode_audio(data)
    audio_s = len(x) / SR
    t1 = time.time()
    x = speech_only(x)
    dur = len(x) / SR
    if dur < MIN_SPEECH_SECONDS:
        res = unknown("not enough speech", dur)
        info = {}
    else:
        fused, base, proto, nwin = score_speech(x)
        res, info = decide(fused, base, proto, dur)
        info["windows"] = nwin
    ms = int((time.time() - t0) * 1000)
    if "reciter" in res and res.get("speechSeconds") is not None:
        res["ms"] = ms
    # Result log only: never audio, never request bodies.
    try:
        rec = res.get("reciter", {})
        log.info(json.dumps({
            "evt": "identify",
            "v": VERSION,
            "result": rec.get("id") or ("unknown" if rec.get("name") is None else rec.get("name")),
            "confidence": rec.get("confidence"),
            "audioSeconds": round(audio_s, 2),
            "speechSeconds": round(dur, 2),
            "bytes": len(data),
            "decodeMs": int((t1 - t0) * 1000),
            "ms": ms,
            **info,
        }, ensure_ascii=False))
    except Exception:
        pass
    return res


@app.get("/health")
def health():
    return {"ok": True, "reciters": len(NAMES), "model": MODEL_NAME, "version": VERSION, "prototypes": int(len(PROTO))}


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
