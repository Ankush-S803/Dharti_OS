# One image runs everything: the website, the API and the background work.   docker compose --profile site up --build
FROM node:24-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

# The Hindi speech model (Apache 2.0, 42 MB) that turns voice notes into words
FROM debian:stable-slim AS speech
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl unzip && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL -o /hi.zip https://alphacephei.com/vosk/models/vosk-model-small-hi-0.22.zip \
 && echo "7c50a10866889f0ac21d912c20537a055a597ed09fc1d3e5bcd798f9f0017e48  /hi.zip" | sha256sum -c \
 && unzip -q /hi.zip -d / && mv /vosk-model-small-hi-0.22 /hi

FROM python:3.13-slim
# libgomp1 is needed by the rain model
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/*
WORKDIR /site
COPY backend/requirements.txt backend/
RUN pip install --no-cache-dir -r backend/requirements.txt
COPY backend/ backend/
COPY download/ download/
COPY --from=web /web/dist web/dist
COPY --from=speech /hi speech/hi
RUN useradd --create-home dharti && mkdir -p /data && chown dharti /data
USER dharti
ENV SPEECH_MODEL=/site/speech/hi UPLOAD_DIR=/data COOKIE_SECURE=true PYTHONUNBUFFERED=1
WORKDIR /site/backend
CMD ["python", "-m", "app.start"]
