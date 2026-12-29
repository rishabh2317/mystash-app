# Find P1-C

Base 49f4881 includes both earlier phases. The Gemini provider, request, parser and Creator Studio are unchanged.

## Visual coverage

For v2 local fallback, run the existing bounded shot scan for product-only scopes too. It covers up to 120 seconds and 96 grayscale samples. Preserve uniform fallback and the metadata fast path. Spend at most half the remaining stage-three slots (maximum two) on missed timestamp cues separated by at least 750 ms. Other slots retain the scene and gap planner. Auxiliary OCR uses the nearest available frame within 500 ms of a target. Hold one OCR slot for a missed late cue when capacity remains. If no deeper pass is admitted, that slot can go unused. No higher frame, model or Cloud Vision caps. This remains sampling, with no guarantee of exhaustive identification.

## Merchant efficiency

Within one v2 video Find, concurrent or repeated identical Serper queries and page inputs share work for the same provider instance. Isolate returned data by cloning. Do not remember failures as valid evidence or share private image or Creator results. Successful searches survive optional cache write errors. A Serper 401, 403 or 429 suppresses additional uncached calls to that provider during the same Find, while cache reads and discovery remain available. No cross-user circuit breaker. Batches exceeding the six-page allowance prioritize typed identifiers, brand plus model and merchant links in processing order only. Tail items can still remain discovery leads. No increases to paid request budgets.

Operation counters include find_shared_pages, find_shared_searches, find_search_skipped_unavailable, find_search_cache_read_error, find_search_cache_write_error, find_ocr_frames, find_logo_frames and find_ocr_reserved.

## Resilience and operations

Shared schema, account, token, public release and fleet gates remain required. Find checks its budget RPC and the coverage column separately. Failed video prerequisites block Find readiness, import admission and retries while leaving unrelated APIs independent. Ingestion startup and the release check still require both gates. Use /health/find and scripts/checkFindReady.ts to verify API, worker, queue and compiled build identity. Use /ready/search separately for OpenSearch. No new SQL for P1-C.

Use the [P1-A setup](p1a-product-enrichment.md) and [P1-B setup](p1b-regional-places.md). The selector requires FIND_VIDEO_VERSION=both, FIND_VERSION_SELECTOR=true and EXPO_PUBLIC_FIND_VERSION_SELECTOR=true. An explicit selection takes precedence over automatic assignment. Staging defaults to v2. Credentials, index files and local launch profiles stay out of Git.

## Checks

The non-integration backend suite passed 1,680 tests. Worker replay passed 20 cases and caption/scope parity passed 36 cases against the pinned original. Client tests passed 41 cases. The backend build and backend and client typechecks passed. Focused regressions live in findEfficiency.test.ts. These tests do not measure live accuracy or savings on new videos.
