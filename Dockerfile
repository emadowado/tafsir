FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /srv
COPY requirements.txt .
RUN pip install -r requirements.txt

# Models are bundled at build time: no downloads at runtime, fast cold starts.
COPY models/wespeaker_en_voxceleb_resnet34_LM.onnx models/wespeaker_en_voxceleb_CAM++_LM.onnx models/silero_vad.onnx models/
COPY voiceprints_v3.json .
COPY app ./app

RUN useradd -m appuser && chown -R appuser /srv
USER appuser

ENV PORT=10000
EXPOSE 10000
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-10000} --workers 1"]
