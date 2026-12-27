import asyncio
import base64
import binascii
import json
import logging
import os
import subprocess
import sys
import tempfile
import threading
import time

import numpy as np
import sherpa_onnx
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RESNET_PATH = os.environ.get(
    "RESNET_PATH",
    os.path.join(BASE, "models", "wespeaker_en_voxceleb_resnet34_LM.onnx"),
)
CAMPPLUS_PATH = os.environ.get(
    "CAMPPLUS_PATH",
    os.path.join(BASE, "models", "wespeaker_en_voxceleb_CAM++_LM.onnx"),
)
VAD_PATH = os.environ.get("VAD_PATH", os.path.join(BASE, "models", "silero_vad.onnx"))
VOICEPRINTS_V3_PATH = os.environ.get(
    "VOICEPRINTS_V3_PATH", os.path.join(BASE, "voiceprints_v3.json")
)
VERSION = "3.0.0"
MODEL_NAME = "ensemble(wespeaker_resnet34_LM+wespeaker_CAM++_LM)"

MAX_BYTES = 15 * 1024 * 1024          # audio payload limit
MAX_SECONDS = 90                       # only the first 90 s are analysed
MIN_SPEECH_SECONDS = 1.5               # below this, no reliable voiceprint
SR = 16000

# Real-mic preprocessing: normalize p95 30ms frame RMS to -15 dBFS (0.18), capped at +32 dB.
SILENCE_RMS_FLOOR = 1e-4               # literal digital silence (< -80 dBFS)
TARGET_P95_RMS = 0.18
MAX_NORM_GAIN = 40.0

# Adaptive VAD thresholds
VAD_HI_THRESHOLD = 0.45
VAD_HI_MIN_SECONDS = 2.5
VAD_LO_THRESHOLD = 0.22
ENERGY_MIN_DYNAMICS_DB = 4.0
ENERGY_MIN_SPEECH_BAND_RATIO = 0.45

# Dual-model ensemble scoring weights
W_RESNET = 1.2
W_CAMPPLUS = 1.0
W_SUM = W_RESNET + W_CAMPPLUS
W_PROTO = 1.5
W_WINDOWS = 1.0
WIN_SECONDS = 3.0
MAX_WINDOWS = 6

# Calibrated confidence thresholds (cal_B):
# HIGH and MEDIUM require BOTH neural architectures to agree on top-1.
HIGH_MARGIN, HIGH_RAW = 4.5, 0.70
MED_MARGIN, MED_RAW = 2.8, 0.58
LOW_AGREE_MARGIN, LOW_AGREE_RAW = 1.2, 0.45
LOW_DISAGREE_MARGIN, LOW_DISAGREE_RAW = 2.8, 0.55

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
_extractors = {
    "resnet34": sherpa_onnx.SpeakerEmbeddingExtractor(
        sherpa_onnx.SpeakerEmbeddingExtractorConfig(
            model=RESNET_PATH, num_threads=1, provider="cpu"
        )
    ),
    "campplus": sherpa_onnx.SpeakerEmbeddingExtractor(
        sherpa_onnx.SpeakerEmbeddingExtractorConfig(
            model=CAMPPLUS_PATH, num_threads=1, provider="cpu"
        )
    ),
}


def _make_vad_cfg(threshold: float, min_speech: float = 0.25):
    cfg = sherpa_onnx.VadModelConfig()
    cfg.silero_vad.model = VAD_PATH
    cfg.silero_vad.threshold = threshold
    cfg.silero_vad.min_silence_duration = 0.25
    cfg.silero_vad.min_speech_duration = min_speech
    cfg.sample_rate = SR
    return cfg


_vad_cfg_hi = _make_vad_cfg(VAD_HI_THRESHOLD, 0.25)
_vad_cfg_lo = _make_vad_cfg(VAD_LO_THRESHOLD, 0.20)

with open(VOICEPRINTS_V3_PATH, encoding="utf-8") as fh:
    _vp = json.load(fh)
NAMES = [r["name"] for r in _vp["reciters"]]
IDS = [r["id"] for r in _vp["reciters"]]


def _load_bank(key: str):
    m = _vp["models"][key]
    mat = np.array(m["centroids"], dtype=np.float32)
    mat /= np.linalg.norm(mat, axis=1, keepdims=True) + 1e-9
    proto = np.array([p["e"] for p in m["prototypes"]], dtype=np.float32)
    proto /= np.linalg.norm(proto, axis=1, keepdims=True) + 1e-9
    owner = np.array([p["owner"] for p in m["prototypes"]], dtype=np.int32)
    return mat, proto, owner


BANKS = {
    "resnet34": _load_bank("resnet34"),
    "campplus": _load_bank("campplus"),
}


def decode_and_preprocess(data: bytes):
    """Decode any container (wav, webm/opus, mp4/aac, m4a, mp3, ogg, ...) to 16 kHz mono float32,
    apply 80 Hz high-pass filter, DC removal, and p95 frame-RMS loudness normalization."""
    fd, path = tempfile.mkstemp(prefix="rec_")
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
        cmd = [
            "ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error",
            "-i", path, "-vn", "-ac", "1", "-ar", str(SR),
            "-af", "highpass=f=80",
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
    x = np.frombuffer(p.stdout, dtype=np.float32).copy()
    audio_s = len(x) / SR
    if len(x) == 0:
        return x, audio_s, 0.0
    x = x - float(np.mean(x))
    raw_rms = float(np.sqrt(np.mean(x * x)))
    if raw_rms < SILENCE_RMS_FLOOR:
        return np.zeros(0, dtype=np.float32), audio_s, raw_rms
    n = int(0.03 * SR)
    k = len(x) // n
    if k >= 4:
        f = x[: k * n].reshape(k, n)
        frms = np.sqrt(np.mean(f * f, axis=1))
        p95 = float(np.percentile(frms, 95))
    else:
        p95 = raw_rms
    if p95 > SILENCE_RMS_FLOOR:
        gain = min(MAX_NORM_GAIN, TARGET_P95_RMS / p95)
        x = np.clip(x * gain, -0.99, 0.99)
    return x, audio_s, raw_rms


def _run_vad(x: np.ndarray, cfg) -> np.ndarray:
    vad = sherpa_onnx.VoiceActivityDetector(cfg, buffer_size_in_seconds=MAX_SECONDS + 30)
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


def frame_dynamics_db(x: np.ndarray) -> float:
    n = int(0.03 * SR)
    k = len(x) // n
    if k < 4:
        return 0.0
    f = x[: k * n].reshape(k, n)
    db = 20.0 * np.log10(np.sqrt((f ** 2).mean(axis=1)) + 1e-9)
    return float(np.percentile(db, 95) - np.percentile(db, 10))


def speech_band_ratio(x: np.ndarray) -> float:
    if len(x) < 1024:
        return 0.0
    sl = x[: min(len(x), 4 * SR)]
    spec = np.abs(np.fft.rfft(sl)) ** 2
    freqs = np.fft.rfftfreq(len(sl), 1.0 / SR)
    total = float(np.sum(spec)) + 1e-12
    band = float(np.sum(spec[(freqs >= 180) & (freqs <= 3800)]))
    return band / total


def energy_active_frames(x: np.ndarray) -> np.ndarray:
    n = int(0.03 * SR)
    k = len(x) // n
    if k < 10:
        return x
    f = x[: k * n].reshape(k, n)
    frms = np.sqrt(np.mean(f * f, axis=1))
    thr = max(float(np.percentile(frms, 40)), 0.015)
    keep = f[frms >= thr]
    return keep.reshape(-1) if len(keep) else np.zeros(0, dtype=np.float32)


def adaptive_speech(x: np.ndarray):
    """3-stage adaptive recitation VAD:
    1) Silero VAD (0.45) on normalized audio;
    2) Silero VAD (0.22) for reverberant / melodic Quran recitation;
    3) Energy active-frame VAD only when genuine vocal dynamics & speech-band energy exist."""
    if len(x) < int(MIN_SPEECH_SECONDS * SR):
        return np.zeros(0, dtype=np.float32), "silence"
    sp = _run_vad(x, _vad_cfg_hi)
    if len(sp) >= int(VAD_HI_MIN_SECONDS * SR):
        return sp, "silero_hi"
    sp2 = _run_vad(x, _vad_cfg_lo)
    if len(sp2) >= int(MIN_SPEECH_SECONDS * SR):
        return sp2, "silero_lo"
    dyn = frame_dynamics_db(x)
    sbr = speech_band_ratio(x)
    if dyn >= ENERGY_MIN_DYNAMICS_DB and sbr >= ENERGY_MIN_SPEECH_BAND_RATIO:
        sp3 = energy_active_frames(x)
        if len(sp3) >= int(MIN_SPEECH_SECONDS * SR):
            return sp3, "energy_vad"
    return np.zeros(0, dtype=np.float32), "noise_or_silence"


def _embed(ext, x: np.ndarray) -> np.ndarray:
    s = ext.create_stream()
    s.accept_waveform(sample_rate=SR, waveform=x)
    s.input_finished()
    v = np.array(ext.compute(s), dtype=np.float32)
    return v / (np.linalg.norm(v) + 1e-9)


def _znorm(s: np.ndarray) -> np.ndarray:
    return (s - s.mean()) / (s.std() + 1e-6)


def _score_one_model(key: str, sp: np.ndarray, starts: np.ndarray | None, win_len: int):
    ext = _extractors[key]
    mat, proto, owner = BANKS[key]

    def raw_and_fused(v: np.ndarray):
        base = mat @ v
        ps = proto @ v
        pr = np.full(len(IDS), -1.0, dtype=np.float32)
        np.maximum.at(pr, owner, ps)
        return _znorm(base) + W_PROTO * _znorm(pr), base, pr

    with _lock:
        if starts is not None and len(starts) > 0:
            wins = [_embed(ext, sp[int(st) : int(st) + win_len]) for st in starts]
            full = np.mean(wins, axis=0)
            full = full / (np.linalg.norm(full) + 1e-9)
        else:
            wins = []
            full = _embed(ext, sp)

    fused, base, pr = raw_and_fused(full)
    if len(wins) > 1 and W_WINDOWS:
        fused = fused + W_WINDOWS * np.mean([raw_and_fused(w)[0] for w in wins], axis=0)
    raw = np.maximum(base, pr)
    return fused, raw, len(wins)


def score_speech(sp: np.ndarray):
    win_len = int(WIN_SECONDS * SR)
    if len(sp) > win_len:
        n = min(MAX_WINDOWS, max(2, int(round(len(sp) / win_len))))
        starts = np.linspace(0, len(sp) - win_len, n).round().astype(int)
    else:
        starts = None

    f_r34, r_r34, nwin = _score_one_model("resnet34", sp, starts, win_len)
    f_cam, r_cam, _ = _score_one_model("campplus", sp, starts, win_len)

    fused = (W_RESNET * f_r34 + W_CAMPPLUS * f_cam) / W_SUM
    raw = (W_RESNET * r_r34 + W_CAMPPLUS * r_cam) / W_SUM
    agree = int(np.argmax(f_r34)) == int(np.argmax(f_cam))
    return fused, raw, agree, nwin


def unknown(reason: str, duration: float | None = None):
    return {
        "ok": True,
        "reciter": {"name": None, "confidence": "unknown", "score": 0.0, "alternatives": []},
        "reason": reason,
        **({"speechSeconds": round(duration, 2)} if duration is not None else {}),
    }


def decide(fused: np.ndarray, raw_vec: np.ndarray, agree: bool, dur: float, vad_how: str):
    order = np.argsort(-fused)
    t1, t2 = int(order[0]), int(order[1])
    margin = float(fused[t1] - fused[t2])
    raw = float(raw_vec[t1])

    if agree and margin >= HIGH_MARGIN and raw >= HIGH_RAW:
        conf = "high"
    elif agree and margin >= MED_MARGIN and raw >= MED_RAW:
        conf = "medium"
    elif (agree and margin >= LOW_AGREE_MARGIN and raw >= LOW_AGREE_RAW) or (
        (not agree) and margin >= LOW_DISAGREE_MARGIN and raw >= LOW_DISAGREE_RAW
    ):
        conf = "low"
    else:
        conf = "unknown"

    if dur < 3.0 and conf == "high":
        conf = "medium"
    if vad_how == "energy_vad" and conf == "high":
        conf = "medium"

    info = {
        "top": IDS[t1],
        "fused": round(float(fused[t1]), 3),
        "margin": round(margin, 3),
        "raw": round(raw, 4),
        "agree": agree,
        "vad": vad_how,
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


_compute_lock = threading.Lock()


class ClientGone(Exception):
    pass


def _identify_locked(data: bytes):
    x, audio_s, raw_rms = decode_and_preprocess(data)
    t1 = time.time()
    sp, vad_how = adaptive_speech(x)
    dur = len(sp) / SR
    if dur < MIN_SPEECH_SECONDS:
        return (
            unknown("not enough speech", dur),
            {"vad": vad_how, "rawRms": round(raw_rms, 5)},
            audio_s,
            dur,
            t1,
        )
    fused, raw_vec, agree, nwin = score_speech(sp)
    res, info = decide(fused, raw_vec, agree, dur, vad_how)
    info["windows"] = nwin
    info["rawRms"] = round(raw_rms, 5)
    return res, info, audio_s, dur, t1


def identify_bytes(data: bytes, gone=None) -> dict:
    t0 = time.time()
    with _compute_lock:
        if gone is not None and gone.is_set():
            log.info(
                json.dumps(
                    {
                        "evt": "identify",
                        "v": VERSION,
                        "result": "dropped",
                        "reason": "client disconnected",
                        "bytes": len(data),
                    }
                )
            )
            raise ClientGone()
        tq = time.time()
        res, info, audio_s, dur, t1 = _identify_locked(data)
    ms = int((time.time() - t0) * 1000)
    if "reciter" in res and res.get("speechSeconds") is not None:
        res["ms"] = ms
    try:
        rec = res.get("reciter", {})
        log.info(
            json.dumps(
                {
                    "evt": "identify",
                    "v": VERSION,
                    "result": rec.get("id")
                    or ("unknown" if rec.get("name") is None else rec.get("name")),
                    "confidence": rec.get("confidence"),
                    "audioSeconds": round(audio_s, 2),
                    "speechSeconds": round(dur, 2),
                    "bytes": len(data),
                    "queueMs": int((tq - t0) * 1000),
                    "decodeMs": int((t1 - tq) * 1000),
                    "ms": ms,
                    **info,
                },
                ensure_ascii=False,
            )
        )
    except Exception:
        pass
    return res


@app.get("/health")
def health():
    return {
        "ok": True,
        "reciters": len(NAMES),
        "model": MODEL_NAME,
        "version": VERSION,
        "prototypes": int(len(BANKS["resnet34"][1]) + len(BANKS["campplus"][1])),
    }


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
        return JSONResponse({"ok": False, "error": "audio too large"}, status_code=413)

    gone = threading.Event()
    task = asyncio.create_task(run_in_threadpool(identify_bytes, data, gone))
    try:
        while not task.done():
            if await request.is_disconnected():
                gone.set()
                return JSONResponse({"ok": False, "error": "client disconnected"}, status_code=499)
            try:
                await asyncio.wait_for(asyncio.shield(task), timeout=0.5)
            except asyncio.TimeoutError:
                pass
        res = task.result()
    except ClientGone:
        return JSONResponse({"ok": False, "error": "client disconnected"}, status_code=499)
    except ValueError as e:
        return JSONResponse({"ok": False, "error": str(e)}, status_code=400)
    except subprocess.TimeoutExpired:
        return JSONResponse({"ok": False, "error": "audio decode timed out"}, status_code=504)
    except Exception:
        return JSONResponse({"ok": False, "error": "identification failed"}, status_code=500)

    return JSONResponse(res)
