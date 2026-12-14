# Private Stash search

Signed-in Products and Places use `POST /stash/search` with `tab`, `query`, optional `category` and optional `cursor`. Clearing the field restores the existing browse endpoint for that tab. The mobile field uses the shared 300 ms Search debounce. Responses reuse the Stash card projections and return up to 24 display items.

## Ownership and freshness

The verified session supplies the owner. Supabase clients cannot execute the private search RPC or read its internal view. PostgreSQL reads active memberships and indexes selected fields on the underlying rows. Each source edit updates its index in the same transaction. Place matches join through the revisioned group memberships used by browse. A match on a secondary source can return its existing group. Refining a linked hypothesis invalidates affected owners' Place revisions.

Product search tracks revisions for saves, removals, ownership transfers, source edits and catalog merges. Hydration revalidates membership, and the API checks the account and revision again before returning. A changed revision yields HTTP 409 and the client restarts from the first page. HMAC-protected continuations bind the owner, query, category, tab, ranking version and last sort tuple. This avoids retaining an owner's ranked result set or a server-side query session.

Private requests stay outside the public search index, trending, suggestion and analytics handlers. The query travels in the POST body. Operational events record the surface, tab, status, empty-result indicator and elapsed time. Keep request-body capture disabled for this endpoint in any upstream proxy or telemetry system.

## Ranking and cost

Normalization and synonym lists come from global Search. Private retrieval uses exact models and identifiers, title and token prefixes, PostgreSQL full-text search and trigram word similarity. Numeric queries exclude fuzzy candidates. Display strings retain their original spelling. Ties use saved time and stable membership identity. For alphabetic queries, a full page of title-prefix matches can be returned directly. When fewer qualify, the database ranks the full lexical candidate set.

The index has no embedding worker, external query provider or additional hosted service. Reconsider semantic ranking only with a separately judged descriptive-query set and measured incremental relevance, latency and cost.

## Verification and rollout

Run `python3 backend/scripts/publicStashSqlScratch.py --stash-search` with the PostgreSQL client and server tools on PATH. The suite creates a disposable cluster, synthetic accounts and grouped-place fixtures. Set `STASH_TEST_EXHAUSTIVE=true` to walk all matching keys in the 10,000-save fixtures. Set `STASH_TEST_POSTGREST` to a local PostgREST executable to additionally benchmark the production route, Supabase repositories and card hydration over localhost. That benchmark injects a synthetic authenticated owner and reports 50 samples per workload at concurrency 10. The Place fixtures have warm group projections. Hosted network latency, authentication-provider latency and cold group construction require separate staging measurements.

Before enabling the feature, validate the migration against a representative copy of the database, including index build time, lock duration, relation sizes and write overhead. The migration builds indexes in a transaction. Large live tables need an appropriate maintenance window or a separately rehearsed concurrent index rollout. Supply a random `STASH_SEARCH_CURSOR_SECRET` of at least 32 characters across all API replicas. Enable `STASH_SEARCH_ENABLED=true` on the backend before distributing a client with `EXPO_PUBLIC_STASH_SEARCH_ENABLED=true`. Both flags default off. Rotating the cursor secret invalidates outstanding continuations.

## Local acceptance results

On PostgreSQL 17 and PostgREST 16.8, the highest hydrated API p95 among the measured selective, broad and continuation workloads was 83.3 ms at 100 saves, 42.7 ms at 1,000 and 109.9 ms at 10,000. At 10,000 saves the selective first pages took 27.4 ms for Products and 28.3 ms for Places. The broad Place continuation was the slowest measured case.

All 13 synthetic relevance checks passed at each size. Single-relevant-item nDCG@10 was 1.000 on the positive fixtures. The suite traversed 6,999 matching Products and 10,000 matching Places with unique keys. The synthetic corpus used 6.38 MiB for the additional search indexes. Warm selective queries at 10,000 saves recorded 2,449 shared-buffer hits for Products and 3,261 for Places, with zero physical reads. One catalog refinement took 4.1 ms including existing triggers, with 1.0 ms in the new revision trigger.

Expo Go passed the keyboard, tab-switching, second-page, no-match and clear flows on a physical Pixel 7 Pro at its original size and at 360 × 640 dp. The device used synthetic API responses. The database and HTTP load tests exercised actual lookup and hydration separately.
