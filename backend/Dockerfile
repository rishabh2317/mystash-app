# Render root directory / Docker build context: backend
# Runtime secrets must be supplied by Render, never as build arguments or COPYs.
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim AS runtime
ENV MYSTASH_TOKEN_PILOT_ENABLED=true FINOPS_METERING_ENABLED=true
ENV NODE_ENV=production \
    INGEST_WORKER_EMBEDDED=false \
    PATH="/opt/video-tools/bin:${PATH}"
# Keep YouTube extraction support current and include the packaged JS challenge solver.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates ffmpeg zbar-tools python3 python3-venv \
    && python3 -m venv /opt/video-tools \
    && /opt/video-tools/bin/pip install --no-cache-dir "yt-dlp[default]==2026.10.26" \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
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
