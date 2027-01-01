# Find MVP release decision

**Hold public rollout.** The release candidate is running on local staging. The production backend, worker and mobile artifact have not been verified together.

## Frozen scope

The release worktree is `codex/find-p1c` at base `64718bc` with local changes. The API and worker on local staging report build `c437e2544c536f4b0cfac4f2fd2a3aee`. The digest covers backend runtime files. It does not identify the mobile binary or deployment settings.

No extraction tuning was performed during stabilization. The API must return every authorized source record. Filtering canonical duplicates there reduced 1,006 records to two in a PostgreSQL fixture, invalidating source-specific actions. The fix restores the source records and lets the existing client display one preferred card per canonical identity. It preserves explicit distinct instances and keeps merchant actions with their source. This does not merge uncertain descriptions.

The two production Dockerfiles explicitly set `FIND_VIDEO_VERSION=v2` and `FIND_VERSION_SELECTOR=false`. The backend image includes the pinned local speech build by default. The public web/API image does not run ingestion. The EAS production profile disables `EXPO_PUBLIC_FIND_VERSION_SELECTOR`. A non-container deployment must set the version explicitly. The underlying unset policy remains v1.

## Verification

- Final targeted suites passed with 549 backend tests and 70 client tests. The seven capture and QA tests and 3,645 offline UI checks passed. Client and backend type checks passed. The client check used a clean Expo source mirror with the same mobile files. An earlier mixed scratch directory incorrectly included extra backend files at the client root.
- The disposable PostgreSQL integration passed the original 1,006-row contract and five end-to-end fixtures covering Reel, YouTube partial, web zero, gallery and camera. Coverage included ownership, private saves, membership removal and restoration, late offers, retries, delivery and restart.
- Disposable PostgreSQL wallet tests passed concurrent reservations, idempotent replay, crash recovery, settlement, refill and reconciliation. The Redis worker checks passed 20 tests. Original v1 and current policy parity passed 36 fixture cases.
- Local staging rolled back to v1, passed the schema and worker preflight, then switched to v2 and passed again. Both runs checked queue and build identity. No live wallet transaction was used for this test.
- On Pixel, the saved Statik 360 Pro link opened the official product URL in Chrome. After restart, the saved card still showed three merchants, the affordable watches showed one confirmed product and nine suggestions, and the home screen had no selector. All nine saved detail and activity totals matched. No paid submission, live save mutation, retry, purchase or wallet operation was performed on the signed-in account.

## Open release gates

1. The EAS production profile and project environment did not supply `EXPO_PUBLIC_MYSTASH_INGEST_URL`, `EXPO_PUBLIC_SUPABASE_URL` or `EXPO_PUBLIC_SUPABASE_ANON_KEY`. Check any external build injection before release. Use the approved production project and public client key only. Never ship a service role key. A QA endpoint is configured separately.
2. The public Find health route returned HTTP 404 on `mystash.in` and `mystash-free-test.onrender.com`. The development API at `api-dev.mystash.in` returned HTTP 503 with a shared schema incompatibility. These probes do not establish which host is the intended production API or which dependency failed. No remote schema or deployment was changed.
3. On the confirmed target, check shared schema, account/session, wallet and video migrations, provider metering, runtime tools and alert delivery. Run `npm run find:ready` from backend with production worker configuration and `FIND_READY_API_URL` pointing at the actual API. Match the API and all consumers to the same release. Verify a production-profile mobile artifact with a dedicated test account, including new submission, duplicate, save, retry and settlement. No live production monitoring or alert delivery was verified.
4. Known quality limitations include missing photos, unresolved model aliases and slow Instagram cases. See [the paired benchmark](paired-nine-v1-v2.md). Those limitations remain frozen.

## Rollback

Drain active jobs before changing both API and ingestion workers to `FIND_VIDEO_VERSION=v1`. Leave selectors disabled, keep the additive migrations and existing results, restart both roles and run the same readiness check. Verify a new test source because an existing READY source can be reused. This changes the running policy, not the backend revision. Return both roles to v2 only after the deployment gate passes.

## Container verification

A real build exposed a missing Git executable in the compiler stage. The fix installs Git only there. The local Linux ARM64 backend image built successfully with the pinned speech model checksum and yt-dlp 2026.12.12. Its build digest matched staging. An offline container checked the v1 override and decoded a synthetic silent sample with the packaged Whisper executable. This checks packaging, not transcript accuracy. The temporary image and compiler layers were removed after verification. No image was published. The separate public web image and a production Android binary were not built.
