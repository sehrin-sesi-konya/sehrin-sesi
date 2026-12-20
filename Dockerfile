FROM python:3.12-slim

RUN useradd --create-home --shell /bin/bash appuser
WORKDIR /app

COPY app.py ./
COPY docs ./docs

ENV HOST=0.0.0.0 \
    PORT=8080 \
    SEHRIN_SESI_DB_PATH=/tmp/sehrin_sesi.db \
    PYTHONUNBUFFERED=1

USER appuser
EXPOSE 8080

CMD ["python", "app.py"]
