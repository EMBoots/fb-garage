# Garage – car repair workspace
# Data (accounts, cars, search index) lives in /data, the extracted LEMON manuals in /manuals.
FROM python:3.13-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    GARAGE_HOST=0.0.0.0 \
    GARAGE_PORT=8765 \
    GARAGE_DATA=/data \
    GARAGE_MANUALS=/manuals

WORKDIR /app
# every .py module server.py imports (tests/test_server.py checks this list)
COPY server.py store.py fun.py backup.py locations.py notify.py ed25519.py track.py wrapped.py libs.py calfeed.py carshare.py overview.py ./
# patch notes the Discord bot posts in #peeg_patches after an update (notify.post_patches)
COPY patches.json ./
COPY tools ./tools
COPY app ./app
# defaults copied into an empty /data on first start (manual registry + cached store catalogs)
COPY data/manuals.json ./seed/manuals.json
COPY data/rockauto ./seed/rockauto
COPY data/partsgeek ./seed/partsgeek

RUN useradd --system --uid 1000 --home /app garage \
 && mkdir -p /data /manuals \
 && chown garage /data /manuals
USER garage

EXPOSE 8765
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8765/api/health', timeout=4)" || exit 1

CMD ["python", "server.py"]
