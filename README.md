# tafsir-reciter-id

Speaker-voiceprint reciter identification for «تفسّر» — feature «مَن القارئ؟».

- Model: `wespeaker_en_voxceleb_resnet34_LM.onnx` (sherpa-onnx, CPU) + Silero VAD for speech-only segments.
- Voiceprints: 36 reciters, averaged L2-normalised embeddings from everyayah.com ayah clips (`voiceprints.json`).
- Runtime: FastAPI + ffmpeg, ~290 MB RAM, no external calls, zero LLM tokens.

## API

`GET /health` → `{"ok": true, "reciters": 36, "model": "..."}`

`POST /identify` JSON `{"audioBase64": "...", "mimeType": "audio/webm"}` (also accepts a `data:` URL, multipart `file`, or a raw audio body).
Formats: WebM/Opus, MP4/M4A/AAC, MP3, OGG, WAV.

```json
{"ok": true, "reciter": {"name": "الشيخ مشاري راشد العفاسي", "confidence": "high", "score": 0.85, "alternatives": ["..."]}}
```

Confidence: `high` score ≥ 0.68 and margin over #2 ≥ 0.06; `medium` ≥ 0.52; `low` ≥ 0.42; otherwise `name: null, confidence: "unknown"`.
Clips with < 1.5 s of detected speech return `unknown`.

## Rebuilding voiceprints

Enrollment/benchmark scripts (`download.py`, `build_voiceprints.py`) expect `audio/enroll` and `audio/test` folders (not committed).
