# Render root directory / Docker build context: backend
# Runtime secrets must be supplied by Render, never as build arguments or COPYs.
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

# Package local speech for the MVP ingestion worker. API-only builds can opt out.
FROM node:22-bookworm-slim AS speech
ARG FIND_BUILD_SPEECH=true
RUN mkdir /opt/find-speech && if [ "$FIND_BUILD_SPEECH" = true ]; then \
    apt-get update && apt-get install -y --no-install-recommends ca-certificates curl git cmake build-essential && \
    curl -fsSL --retry 2 https://codeload.github.com/ggml-org/whisper.cpp/tar.gz/refs/tags/v1.7.6 -o whisper.tgz && \
    echo '166140e9a6d8a36f787a2bd77f8f44dd64874f12dd8359ff7c1f4f9acb86202e  whisper.tgz' | sha256sum -c - && \
    tar -xzf whisper.tgz && \
    cmake -S whisper.cpp-1.7.6 -B /tmp/build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF -DWHISPER_BUILD_TESTS=OFF && \
    cmake --build /tmp/build --target whisper-cli -j2 && \
    cp /tmp/build/bin/whisper-cli /opt/find-speech/ && \
    cp whisper.cpp-1.7.6/LICENSE /opt/find-speech/LICENSE && \
    curl -fsSL --retry 2 https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin -o /opt/find-speech/ggml-tiny.bin && \
    echo 'be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21  /opt/find-speech/ggml-tiny.bin' | sha256sum -c -; fi

FROM node:22-bookworm-slim AS runtime
ENV MYSTASH_TOKEN_PILOT_ENABLED=true FINOPS_METERING_ENABLED=true
# Keep API and worker pinned together. Override both with v1 for rollback.
ENV FIND_VIDEO_VERSION=v2 FIND_VERSION_SELECTOR=false
ENV NODE_ENV=production \
    INGEST_WORKER_EMBEDDED=false \
    PATH="/opt/video-tools/bin:${PATH}"
# Keep YouTube extraction support current and include the packaged JS challenge solver.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates ffmpeg zbar-tools python3 python3-venv \
    && python3 -m venv /opt/video-tools \
    && /opt/video-tools/bin/pip install --no-cache-dir "yt-dlp[default]==2026.12.12" \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=speech /opt/find-speech/ /opt/find-speech/
ENV FIND_WHISPER_BIN=/opt/find-speech/whisper-cli FIND_WHISPER_MODEL=/opt/find-speech/ggml-tiny.bin
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/package.json ./package.json
ENV MYSTASH_YOUTUBE_PYTHON=/opt/video-tools/bin/python
COPY --chown=node:node config/youtube-download.py ./config/youtube-download.py
COPY --chown=node:node config/shopping.json ./config/shopping.json
COPY --chown=node:node config/mystash-tokens.json ./config/mystash-tokens.json
USER node
# Render injects PORT; index.ts already binds 0.0.0.0.
# Override CMD per worker service; do not use this image to run migrations.
CMD ["node", "dist/index.js"]
