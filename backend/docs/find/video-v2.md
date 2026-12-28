# Comparing Find video v1 and v2

This opt-in policy applies to user-import videos. Both versions use the same content source processor, progressive extractor, merchant resolution, place resolution, discovery destinations, wallet and provider meters. The default is v1. Changing the rollout setting does not invalidate existing READY sources or delete discoveries.

## Before enabling v2

1. Apply `supabase/migrations/20261228120000_find_video_coverage.sql` after the wallet migrations. The service role needs access to the budget function. Use the normal migration process and refresh the PostgREST schema cache.
2. On the ingestion worker install yt-dlp, ffmpeg, ffprobe and a local whisper.cpp CLI with a multilingual model. For Docker, build the worker with `--build-arg FIND_BUILD_SPEECH=true` and use `/opt/find-speech/whisper-cli` and `/opt/find-speech/ggml-tiny.bin`. Set `FIND_WHISPER_BIN` (default `whisper-cli`) and `FIND_WHISPER_MODEL` to the model file path. The local smoke test used whisper.cpp v1.7.6 and multilingual tiny. Use a private writable temp directory and size worker concurrency for CPU, memory and disk. Each speech process uses two threads, a 90 second inference timeout and at most 30 minutes of decoded audio. Longer recordings with only local transcription get partial coverage.
3. Use `FINOPS_METERING_ENABLED=true` and identical settings on the API and all ingestion workers. Set `FIND_VIDEO_VERSION=both` and `FIND_V2_PERCENT=50` for a stable split by public source ID. Use `v2` for all new video work or `v1` to roll back. Drain active work before switching. Leave the additive migration in place.
4. Start the existing ingestion worker under its normal queue admission policy. From backend with the worker environment loaded, run `npm run find:ready`. It checks the schema, local executable availability, model readability, Redis persistence, pause state and a connected content-source-processing worker in the selected Redis database. Run a fresh canary to confirm actual completion. An API-only deployment cannot process jobs.

## Reproducible checks from backend

- `npm run find:replay` uses deterministic fixtures and no vendor credentials. The multi-product fixture expects three saved candidates in v1 and nine in v2, including one descriptive search lead. The Hindi transcript fixture includes a mention at 94 seconds. These are regression expectations, not measured recall.
- `npm run find:worker-check` requires redis-server and uses a temporary Unix socket. It exercises concurrent BullMQ workers, eight submissions, two unique jobs and the actual processor with fixture providers and in-memory repositories.
- `python3 -B scripts/finopsSqlScratch.py` exercises the wallet and cost checks in a disposable database. Use the project's PostgreSQL test prerequisites.

## Paired test on one URL

Load staging credentials and the worker environment, then run from backend

```sh
FINOPS_METERING_ENABLED=true FIND_COMPARE_LIVE=true npm run find:compare -- '<public video URL>'
```

This incurs provider spend for both arms. A pair runs sequentially in randomized order. Match JSON lines by pair ID. Each arm has its own background operation, bypasses the extraction cache and frame uploads, and creates no user imports or wallet debits. Upstream caches and cooldowns can still affect timing. The paired test measures extraction, excluding merchant and place resolution, queue delay and durable lease replay. Direct video uses an isolated first-attempt grant. To repeat only the refined arm append `--v2-only` after the URL. Use the split rollout for end-to-end timings and wallet receipts. Re-sharing a READY source is a reuse test.

Compare first evidence and total latency, candidate names, verified provider USD, unpriced attempts, stage counters and coverage. Review a fixed sample by hand for correct product and place matches, missed visible subjects, false positives and useful search leads. Compare p50 and p95 by platform, duration and caption availability. Keep reuse separate. Exclude incomplete receipts from cost conclusions. Local compute, storage and network have infrastructure costs outside provider USD.

## Limits and failure handling

V2 accepts sufficiently grounded metadata when list counts and requested branches agree. Incomplete public YouTube results use direct Gemini video first when enabled with `FIND_GEMINI_YOUTUBE_FALLBACK=true` and a configured key or regional worker. Update the regional function together with this worker. Clips cover up to 180 seconds with at most 60 nominal samples. Local recovery checks timed captions before running Whisper. It processes overlapping text windows. Full coverage here means that the routing policy finished, with no guarantee of perfect recall. V2 limits Cloud Vision to three OCR frames for venue-focused videos or two OCR frames, one logo frame and one product crop otherwise. The main visual model still sees the sampled frames. Frame sampling can miss brief objects. A descriptive lead has no invented merchant URL. With no usable evidence there may be no result.

The existing merchant budgets and token settlement remain in force. V2 allows up to ten reasoning dispatches per extraction attempt. Before dispatch it checks recorded spend against the active quote or a 10,000 micro-USD allowance for unreserved work. Default estimates are 1,000 micro-USD for text and 7,500 for visual, 3,000 for deep and 5,500 for clip passes. Override with `FIND_V2_TEXT_MICROS`, `FIND_V2_VISUAL_MICROS`, `FIND_V2_DEEP_MICROS` and `FIND_V2_CLIP_MICROS`. Estimates cannot cap actual provider invoices. Pending or unreadable receipts block additional dispatches. Local speech has no provider debit.

Inspect `content_source_import_progress.video_coverage` for the matching attempt ID and FinOps events `find_video_version`, `find_video_v2` and `find_speech`. Reports contain counters and states, without raw audio or transcript text. Incomplete work keeps available evidence, skips the complete extraction cache and supports explicit retry. The 32-product safety limit can mark products incomplete independently of places.
