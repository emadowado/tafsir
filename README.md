# tafsir-reciter-id

Speaker-voiceprint reciter identification for «تفسّر» — feature «مَن القارئ؟».

- Model: `wespeaker_en_voxceleb_resnet34_LM.onnx` (sherpa-onnx, CPU) + Silero VAD for speech-only segments.
- Voiceprints: 36 reciters, averaged L2-normalised embeddings from everyayah.com ayah clips (`voiceprints.json`).
- Prototypes (v2): `prototypes.json`, per-reciter centroids of independent recordings (clean + simulated speaker-to-mic conditions), used to handle recitations played from a speaker into a mic.
- Runtime: FastAPI + ffmpeg, ~290 MB RAM, no external calls, zero LLM tokens.

## API

`GET /health` → `{"ok": true, "reciters": 36, "model": "...", "version": "2.0.0", "prototypes": 180}`

`POST /identify` JSON `{"audioBase64": "...", "mimeType": "audio/webm"}` (also accepts a `data:` URL, multipart `file`, or a raw audio body).
Formats: WebM/Opus, MP4/M4A/AAC, MP3, OGG, WAV.

```json
{"ok": true, "reciter": {"name": "الشيخ مشاري راشد العفاسي", "confidence": "high", "score": 0.85, "alternatives": ["..."]}}
```

Scoring (v2): z-normalised cosine to the mean voiceprints + 1.5 x z-normalised best cosine to the prototypes, averaged between the whole clip and 3 s sliding windows.

Confidence uses the fused margin (top1 - top2) and the raw cosine of the winner: `high` margin ≥ 4.0 and raw ≥ 0.80; `medium` margin ≥ 3.0 and raw ≥ 0.65; `low` margin ≥ 0.6 and raw ≥ 0.35; otherwise `name: null, confidence: "unknown"`.

Logs: one JSON line per request with result, confidence, scores, durations and timings. Audio is never logged or stored.
Clips with < 1.5 s of detected speech return `unknown`.

## Rebuilding voiceprints

Enrollment/benchmark scripts (`download.py`, `build_voiceprints.py`) expect `audio/enroll` and `audio/test` folders (not committed).
