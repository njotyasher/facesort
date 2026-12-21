FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 FACESORT_DATA=/data FACESORT_MODEL_DIR=/models
RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
# download the face model at build time so the first start is instant
RUN python -c "from insightface.app import FaceAnalysis as F; F(name='buffalo_l', root='/models', allowed_modules=['detection','recognition'], providers=['CPUExecutionProvider']).prepare(ctx_id=-1)"
COPY . .
# fonts come from the npm registry, checked by fingerprint
RUN python deploy/get_fonts.py
# run as an ordinary user, never as root
RUN useradd --uid 10001 --no-create-home facesort && mkdir -p /data && chown -R facesort /data /models
USER facesort
VOLUME ["/data"]
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=4)"
# Caddy sits in front; visitor addresses are read safely inside the app
CMD ["python", "-m", "uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000", "--no-proxy-headers", "--no-server-header", "--timeout-keep-alive", "30"]
