# Comparing Find video v1 and v2

This policy applies to user-import videos. Both versions use the same content source processor, progressive extractor, merchant resolution, place resolution, discovery destinations, wallet and provider meters. The MVP Docker images default to v2 with the selector disabled. An unset non-container environment still selects v1. See the [MVP release decision](mvp-release.md). Changing the rollout setting does not invalidate existing READY sources or delete discoveries.

## Before enabling v2

1. Apply `supabase/migrations/20261228120000_find_video_coverage.sql` after the wallet migrations. The service role needs access to the budget function. Use the normal migration process and refresh the PostgREST schema cache.
2. On the ingestion worker install yt-dlp, ffmpeg, ffprobe and a local whisper.cpp CLI with a multilingual model. The backend Dockerfile now defaults to `FIND_BUILD_SPEECH=true`. Build the worker with this setting and use `/opt/find-speech/whisper-cli` and `/opt/find-speech/ggml-tiny.bin`. Set `FIND_WHISPER_BIN` (default `whisper-cli`) and `FIND_WHISPER_MODEL` to the model file path. The local smoke test used whisper.cpp v1.7.6 and multilingual tiny. Use a private writable temp directory and size worker concurrency for CPU, memory and disk. Each speech process uses two threads, a 90 second inference timeout and at most 30 minutes of decoded audio. Longer recordings with only local transcription get partial coverage.
3. Use `FINOPS_METERING_ENABLED=true` and identical settings on the API and all ingestion workers. For QA only, set `FIND_VIDEO_VERSION=both` and `FIND_V2_PERCENT=50` for a stable split by public source ID. Use `v2` for all new video work or `v1` to roll back. Drain active work before switching. Leave the additive migration in place.
4. Start the existing ingestion worker under its normal queue admission policy. From backend with the worker environment loaded, run `npm run find:ready`. Use a clean compiled backend on the API and workers. Set `FIND_READY_API_URL` to the API origin when it is remote. The check compiles the current checkout to a temporary directory and compares a digest of the runtime with `GET /health/find` and all connected content-source workers in the selected Redis database. Old or unnamed workers fail this check. Run it against each API replica. It checks the coverage column in both/v2 mode, the schema, local executable availability, model readability, Redis persistence, pause state and a connected content-source-processing worker in the selected Redis database. Run a fresh canary to confirm actual completion. An API-only deployment cannot process jobs.

## Reproducible checks from backend

- `npm run find:replay` uses deterministic fixtures and no vendor credentials. The multi-product fixture expects three saved candidates in v1 and nine in v2, including one descriptive search lead. The Hindi transcript fixture includes a mention at 94 seconds. These are regression expectations, not measured recall.
- `npm run find:worker-check` requires redis-server and uses a temporary Unix socket. It exercises concurrent BullMQ workers, eight submissions, two unique jobs and the actual processor with fixture providers and in-memory repositories.
- `python3 -B scripts/finopsSqlScratch.py` exercises the wallet and cost checks in a disposable database. Use the project's PostgreSQL test prerequisites.

## Paired test on one URL

Load staging credentials and the worker environment, then run from backend

```sh
FINOPS_METERING_ENABLED=true FIND_COMPARE_LIVE=true npm run find:compare -- '<public video URL>'
```

The default pair loads the original extractor, parsers, limits and metering code from pushed Git tree `a60ef994962d74c5800ccc578915c82b5e91b04c` with the current installed dependencies. Git must have this object locally. Use `--policy-only` after the URL to compare the two policies in the current checkout. Output includes the revision or source fingerprint, recorded token units, verified subtotal and gross USD. Unpriced attempts and failed extractions leave the gross total unknown. No free-tier or invoice estimates are made.

This incurs provider spend for both arms. A pair runs sequentially in randomized order. Match JSON lines by pair ID. Each arm has its own background operation, bypasses the extraction cache and frame uploads, and creates no user imports or wallet debits. Upstream caches and cooldowns can still affect timing. The paired test measures extraction, excluding merchant and place resolution, queue delay and durable lease replay. Direct video uses an isolated first-attempt grant. To repeat only the refined arm append `--v2-only` after the URL. Use the split rollout for end-to-end timings and wallet receipts. Re-sharing a READY source is a reuse test.

Compare first evidence and total latency, candidate names, verified provider USD, unpriced attempts, stage counters and coverage. Review a fixed sample by hand for correct product and place matches, missed visible subjects, false positives and useful search leads. Compare p50 and p95 by platform, duration and caption availability. Keep reuse separate. Exclude incomplete receipts from cost conclusions. Local compute, storage and network have infrastructure costs outside provider USD.

## Limits and failure handling

V2 accepts sufficiently grounded metadata when list counts and requested branches agree. Incomplete public YouTube results use direct Gemini video first when enabled with `FIND_GEMINI_YOUTUBE_FALLBACK=true` and a configured key or regional worker. Update the regional function together with this worker. Clips cover up to 180 seconds with at most 60 nominal samples. Local recovery checks timed captions before running Whisper. It processes overlapping text windows. Full coverage here means that the routing policy finished, with no guarantee of perfect recall. V2 limits Cloud Vision to three OCR frames for venue-focused videos or two OCR frames, one logo frame and one product crop otherwise. The main visual model still sees the sampled frames. Frame sampling can miss brief objects. A descriptive lead has no invented merchant URL. With no usable evidence there may be no result.

The existing merchant budgets and token settlement remain in force. V2 allows up to ten reasoning dispatches per extraction attempt. Before dispatch it checks recorded spend against the active quote or a 10,000 micro-USD allowance for unreserved work. Default estimates are 1,000 micro-USD for text and 7,500 for visual, 3,000 for deep and 5,500 for clip passes. Override with `FIND_V2_TEXT_MICROS`, `FIND_V2_VISUAL_MICROS`, `FIND_V2_DEEP_MICROS` and `FIND_V2_CLIP_MICROS`. Estimates cannot cap actual provider invoices. Pending or unreadable receipts block additional dispatches. Local speech has no provider debit.

Inspect `content_source_import_progress.video_coverage` for the matching attempt ID and FinOps events `find_video_version`, `find_video_v2` and `find_speech`. Reports contain counters and states, without raw audio or transcript text. Incomplete work keeps available evidence, skips the complete extraction cache and supports explicit retry. The 32-product safety limit can mark products incomplete independently of places.


## P0 follow-up to the [parity audit](find-parity-audit.md)

| Risk | Change and verification |
| --- | --- |
| A specific product settles an incomplete list | `textIdentity` is independent of caption quality, expected product and venue counts, completed windows and requested branches. Grounded complete descriptions can skip video. Promotion, conflicting speech, missing evidence, unmatched links and incomplete lists trigger the existing recovery path within budget. See `findRouting.test.ts` and `findVideoPolicy.test.ts`. |
| A venue caption removes a product | Retain independently observed products. Apply stricter size, confidence and incidental-object filters only to generic venue search leads. A descriptive match remains searchable. No extra provider was added. |
| Disputed emptiness becomes reusable | Empty or incomplete v2 results stay out of the complete cache. Filter combined hits by requested scope and check the scoped cache on a miss. Advance v2 extraction and progress keys to refined-3. Prior READY sources remain intact. Cache write failures preserve valid results. |
| History integration fails | `python3 scripts/findReadinessSqlScratch.py` exercises the existing indexed query overload on disposable PostgreSQL. The old-signature fallback remains covered in `queries.test.ts`. |
| An older worker passes readiness | `npm run find:worker-check` exercises the BullMQ worker identity on private Redis. `release.test.ts` rejects missing, mixed, old or unnamed consumers and a mismatched API. |

Run `npm run find:parity` in backend for 36 offline cases across the pinned tree and both refined policies. They use scripted visual evidence and three request scopes. The tests establish routing behavior, not provider accuracy. The local verification also covered the backend suite, five SQL delivery scenarios and the mobile UI harness. The preflight exercised a local compiled Find route and worker with a disposable queue and read-only staging schema checks.

Keep rollout unchanged until deployed API replicas, workers and any regional video function have been checked. The build digest covers backend code only. Run fresh and repeated device imports and a labeled live benchmark before drawing recall, latency or cost conclusions. A convincing but misleading caption can still pass the fast path when no contradictory evidence is available.
