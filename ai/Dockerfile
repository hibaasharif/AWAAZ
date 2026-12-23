# Awaaz AI service.
#   docker compose up                         -> mock engine (no models, small image, no GPU/internet needed)
#   AI_ENGINE=groq docker compose up --build  -> Groq free tier (lightweight, fast build, no torch needed)
#   AI_ENGINE=real docker compose up --build  -> real models (torch CPU + transformers); models are NOT baked
#     into the image: they are mounted read-only from the Hugging Face cache, HF_HUB_OFFLINE=1.
FROM python:3.13-slim
ARG AI_ENGINE=mock
ARG INSTALL_LOCAL_BALOCHI=0
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 \
    HF_HOME=/models HF_HUB_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 AI_ENGINE=$AI_ENGINE
WORKDIR /srv
COPY requirements-base.txt requirements.txt ./
RUN pip install -r requirements-base.txt && \
    if [ "$AI_ENGINE" = "real" ] || [ "$INSTALL_LOCAL_BALOCHI" = "1" ]; then \
      pip install torch --index-url https://download.pytorch.org/whl/cpu && pip install -r requirements.txt; \
    fi
COPY app ./app
COPY models_lock.docker.json ./models_lock.json
RUN useradd --create-home --uid 10001 ai && chown -R ai /srv
USER ai
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/health').status==200 else 1)"
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
