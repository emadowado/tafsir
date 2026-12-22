
import subprocess, numpy as np, sherpa_onnx

def decode(path_or_bytes, sr=16000):
    """Decode any audio (file path or bytes) to 16kHz mono float32 via ffmpeg."""
    if isinstance(path_or_bytes, (bytes, bytearray)):
        cmd = ["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-i", "pipe:0"]
        inp = bytes(path_or_bytes)
    else:
        cmd = ["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-i", path_or_bytes]
        inp = None
    cmd += ["-vn", "-ac", "1", "-ar", str(sr), "-f", "f32le", "pipe:1"]
    p = subprocess.run(cmd, input=inp, capture_output=True, timeout=60)
    if p.returncode != 0 and not p.stdout:
        raise ValueError("decode failed: " + p.stderr.decode(errors="ignore")[:300])
    return np.frombuffer(p.stdout, dtype=np.float32).copy()

def trim_silence(x, sr=16000, frame_ms=30, rel_db=35.0):
    n = int(sr * frame_ms / 1000)
    if len(x) < n * 2:
        return x
    nf = len(x) // n
    fr = x[: nf * n].reshape(nf, n)
    e = 20 * np.log10(np.sqrt((fr ** 2).mean(axis=1)) + 1e-9)
    thr = e.max() - rel_db
    keep = e > thr
    if keep.sum() == 0:
        return x
    return fr[keep].reshape(-1)

def load_extractor(model, threads=1):
    cfg = sherpa_onnx.SpeakerEmbeddingExtractorConfig(model=model, num_threads=threads, provider="cpu")
    return sherpa_onnx.SpeakerEmbeddingExtractor(cfg)

def embed(ex, x, sr=16000):
    s = ex.create_stream()
    s.accept_waveform(sample_rate=sr, waveform=x)
    s.input_finished()
    v = np.array(ex.compute(s), dtype=np.float32)
    return v / (np.linalg.norm(v) + 1e-9)

def embed_file(ex, path_or_bytes, chunk_s=10.0, trim=True):
    x = decode(path_or_bytes)
    if trim:
        x = trim_silence(x)
    if len(x) < 16000 * 1.0:
        return None, len(x) / 16000
    n = int(chunk_s * 16000)
    chunks = [x[i : i + n] for i in range(0, len(x), n)]
    if len(chunks) > 1 and len(chunks[-1]) < 3 * 16000:
        chunks[-2] = np.concatenate([chunks[-2], chunks[-1]]); chunks.pop()
    embs = [embed(ex, c) for c in chunks[:8]]
    v = np.mean(embs, axis=0)
    return v / (np.linalg.norm(v) + 1e-9), len(x) / 16000
