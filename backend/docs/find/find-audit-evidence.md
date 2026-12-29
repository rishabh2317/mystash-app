# Find audit evidence and reproduction

[Decision](find-parity-audit.md) · [Execution map](find-audit-map.md) · [Interface index](find-audit-index.md)

## Fresh checks on 29 December 2026

GitHub was queried read-only with `git ls-remote origin refs/heads/codex/creator-affiliate-first refs/heads/codex/find-v2-refined`. The only returned pointer matched `git rev-parse 57add3a~2`. The diff from that parent was checked independently of any other worktree.

| Check | Pushed a60ef99 | Refined 57add3a | What was exercised |
|---|---|---|---|
| Backend TypeScript | Pass | Pass | No emit |
| Backend tests excluding explicit integration files | 1,601 passed | 1,631 passed | Node test runner, concurrency 3, no skipped tests |
| Find-named mobile tests | 75 passed | 75 passed | Controllers, client, display and integration fixtures |
| Additional capture, share and place-image tests | 75 passed | 75 passed | Separate file selection excluding Find names |
| UI adapter script | 3,645 checks | 3,645 checks | 2 themes, 2 platform adapters, 7 widths from 320 to 432, large type, native execution false |
| Native source check | Same source tree | Passed | Kotlin ShareStore with validator stub, Swift and XCTest syntax, ShareCore simulator type check. No linked binary. |
| Isolated worker | No matching script | 12 passed | Temporary Redis Unix socket, fixture providers, in-memory persistence, queue dedup and policy replay |
| Disposable PostgreSQL FinOps | Passed | Passed | Admission, receipts, permissions, cost aggregation and wallet checks. Refined includes the new budget RPC via tokenWalletChecks.py. |
| Disposable PostgreSQL Find readiness | **Failed** | **Failed** | 28 PASS records per revision before the same integrated history error |
| Temporary backend builds | Original typecheck only | Passed | Also built c081de8 for deployment comparison |

The tests used separate `git archive` trees, existing installed dependencies and local ephemeral database/socket fixtures. These are not clean-room dependency installations. Initial mobile attempts omitted root alias configuration, public art and native fixtures in the temporary trees. Restoring those tracked inputs resolved the failures without changing application or test code. Both SQL runs had access to the integration script. No integration failure has been excluded from the results.

### Repeating the checks

Use a disposable checkout per revision with the matching dependencies, Node, PostgreSQL 17 and Redis installed. Keep deployment credentials out of fixture runs. In this run the backend and root dependencies were linked from existing installations. Use the entire repository for the UI and history integration.

```sh
# From repository root
node --import ./backend/node_modules/tsx/dist/loader.mjs --test $(find src -iname '*find*test.ts')
node --import ./backend/node_modules/tsx/dist/loader.mjs --test $(find src -name '*.test.ts' | grep -Ei 'capture|share|placeimage|nativeShare|privateimage|placephoto' | grep -vi find)
node scripts/check-find-ui.cjs
python3 -B scripts/check-find-capture-native.py

cd backend
npm run typecheck
node --import tsx --test --test-concurrency=3 $(find src -name '*.test.ts' ! -name '*.integration.test.ts')
python3 -B scripts/findReadinessSqlScratch.py
python3 -B scripts/finopsSqlScratch.py
# Refined only
npm run find:worker-check
```

The native and database scripts assume local SDK/compiler caches and specific PostgreSQL tools. Execute scratch suites sequentially. Record nonzero exit codes even if earlier checks print PASS.

### History failure isolation

Both runs report `ShareError: find_unavailable` with status 503 at `FindQueryService.rpc` line 67, list line 113 and `scripts/findReadinessIntegration.cjs` line 103. Before this, the runner reports success for ownership, recovery races, 1,205-row history, private image handling, capture replay, storage policies, notification delivery, consent and other contracts. Later assertions including the final integrated notification/analytics counts are unverified in this scenario.

The list request adds `p_index=true`. The overload is introduced in `supabase/migrations/20261210190000_find_history_counts_index.sql:254`. The scratch selection in `backend/scripts/findFoundationsSqlScratch.py` includes the 17:00 batch status migration but omits this indexed overload. The direct psql adapter at `scripts/findReadinessIntegration.cjs:26–34` returns SQL error codes. The service retries the legacy signature only on PostgREST `PGRST202`. This is a concrete schema/adapter mismatch consistent with the failure. The wrapped error did not expose the underlying SQLSTATE, so it is not proven to be the sole cause. The new video coverage migration is separately exercised in the FinOps suite. A full fresh-install and upgrade rehearsal remains outstanding.

## Reproduced behavior outside the checked-in tests

These were ephemeral in-memory probes of production functions, with no provider calls. They are not new automated tests. Treat fixture outputs as implementation behavior, not real-world accuracy estimates.

### A. Caption sensitivity and lost product

Use `cfg` and `fixture()` from the start of `backend/src/stages/findVideoPolicy.test.ts` as inputs. Load each revision's own `runProgressiveExtract` and `findings`. For the original revision, use only the fixture definitions from the refined tree. Use the user-import cache scope, cold read, no text reasoner products or places, empty transcript, blank title and the descriptions below. Supply a replayed visual result through the existing injected video recovery port. One product row at second 7 has item and visible evidence “sage green floral dress”, colour “sage green”, empty brand/model/inscription/material and no landmark features. For the refined build run under each `videoVersion` value.

| Description | Requested scope | Original | Refined v1 | Refined v2 |
|---|---|---:|---:|---:|
| Food spots in Paris | Both | 1 | 1 | **0** |
| restaurant #ootd | Both | 1 | 1 | **0** |
| Food spots and outfits | Both | 1 | 1 | 1 |
| Food spots in Paris | Product only | 1 | 1 | 1 |
| restaurant #ootd | Product only | 1 | 1 | 1 |

The combined v2 failures marked products satisfied, places incomplete. A separate blank-title/blank-description control retained the dress in all three executions. With the same text as title rather than description the loss also reproduced. The simulated clip replay has no production duration probe. The comparison concerns retained rows, not clip-duration correctness.

**Reason** — `progressiveExtract.ts:380–387` fixes topic from title and description. `findRouting.ts:145–159` interprets a place topic without known product words as venue-only. Line 225 removes the row. A product-only request bypasses that classification, but the union of visible owners can expand a job to both branches. The user-visible effect after persistence for multiple owners remains untested.

### B. Empty results reaching the cache

Run the refined fixture in v2 with both branches, silent audio, empty reasoner output, the same 120-second fixture containing one high-confidence sage green floral dress object, and a successful video download. Supply every requested additional frame, preserving input frame indices and timestamps in the fixture media result. Record the injected cache writer. Vary only the title.

| Title | Products | Places | Branch satisfaction, products / places | Route | Cache writer |
|---|---:|---:|---|---|---|
| Empty | 1 | 0 | yes / yes | frames | Called |
| Food spots in Paris | 0 | 0 | yes / yes | frames | **Called** |
| My restaurant vlog | 0 | 0 | yes / yes | frames | **Called** |
| Best Food Spots in Amsterdam | 0 | 0 | yes / no | partial | Skipped |
| Top 3 dresses | 1 | 0 | no / yes | partial | Skipped |
| Outfits | 1 | 0 | yes / yes | frames | Called |

The writer received scope `user-import-video-v2-refined-2`. This proves eligibility for a write, not a staging database mutation. An empty result is sometimes correct. The problem is discarding contradictory object evidence and then certifying a complete empty result.

### C. Receipt replay under a shorter policy

Call `downloadOrRecover` with a replay action containing the dress observation above at second 90, both branches enabled, remote allowed and a policy admitting work. Make the download and analysis callbacks throw if called. At 120 seconds replay returns one product. At 60 seconds the same receipt yields `No usable Gemini observations`. The table in `20261208200000_find_youtube_video.sql:3–7` stores import, phase and observations. No original clip length travels with that receipt. This reproduces a policy-boundary failure, not evidence that a real user's policy changed.

## Operational observations

The existing staging launch definitions point to the refined worktree's `backend/dist`. The API and ingestion launch services both reported running. Separate scratch builds compared recursively against that directory yielded zero differences for `c081de8` and 47 diff output lines for `57add3a`, including generated maps. This identifies disk artifacts, not a runtime commit attestation or a production deployment.

The refined `scripts/checkFindReady.ts` completed successfully against reconstructed staging settings. It checks selected schema RPCs, metering prerequisites, binary/model availability and Redis consumer state. An independent zero-row read of `video_coverage` returned HTTP 200. The indexed list RPC for a fresh synthetic UUID returned HTTP 200 and zero rows. No actual user records were queried by these probes. No new Find was submitted.

| Setting or capability | Evidence | Limit |
|---|---|---|
| Both mode, 50% v2, scoped branches, YouTube fallback and visual recovery | Set for both launch roles | Distribution by source. Existing results can bypass fresh work. |
| FinOps and token pilot, share acceptance and suggestions | Set in both profiles | No new wallet debit or settlement tested live. |
| Image ingestion | Enabled on API | Ingestion role did not explicitly set the same flag. The HTTP guard belongs to the API. |
| Whisper and media binaries | Model path present. Staging readiness passed. | No clean worker Docker build or speech-quality validation here. |
| OpenAI, Gemini, Google Places and Serper | Credential presence only | No secret values collected. Presence cannot prove entitlement, cost or continued reachability. |
| Commons photos | Public flag not explicitly disabled, metering enabled | Launch conditions permit it. No live per-venue Commons hit rate measured. |
| Official venue and reusable product image hosts | Both lists empty in inspected launch configuration | Host-gated illustrations unavailable. Verified merchant image paths are separate. |
| Regional YouTube function | No explicit regional switch observed | Deployment, policy compatibility and traffic unverified. |

## Historical four-link evidence

These were prior local metered replays. The two latest links rechecked after final routing adjustments were the earbuds and Amsterdam. Pune and sneaker results came from the preceding replay. The reported set is therefore a per-link summary, not an end-to-end run of one immutable build. The temporary harness extended the checked-in comparison with non-promoting merchant and in-memory place resolution. It did not persist a new owner import, bind every candidate through the real worker, debit the wallet or render a card.

| Input | Earlier Pixel result on staging | Selected refined replay | Seconds | Model tokens | Metered USD |
|---|---|---|---:|---:|---:|
| YouTube earbuds | v2 ready, five products, two photos reported | Five verified resolver decisions with photos | 20.529 | 2,874 | 0.00168757 |
| Instagram Pune | v2 partial, rating parsed as ten | One verified café via metadata | 10.665 | 3,448 | 0.01026237 |
| YouTube sneaker | v1 failed, numeric price path | One visual search description, no verified photo or offer | 17.646 | 5,142 | 0.00457532 |
| YouTube Amsterdam | v1 partial, dish duplication and incomplete verification | Five named leads, three resolved, two unverified | 10.408 | 7,134 | 0.05107778 |
| Selected observations | | | 59.248 | 18,598 | 0.06760304 |

The selected set uses prior local rows labelled verified1, final2, final3 and verified4. All twelve saved development rows including diagnostic and intermediate runs totaled $0.22717006. No additional replay spend occurred in this audit. Metered USD is gross at configured unit rates. Five Amsterdam venue lookups account for $0.048 at the pinned $0.0096 rate. Quotas, credits, infrastructure and actual invoices are separate. Token totals count input, cached input, output and non-overlapping modality units once. A search query is not a model token.

Previous Pixel and development records were summarized without copying user identifiers, raw signed media, environment files, private logs or access tokens. The independent [five-link report](refined-p0-results.md) covers different videos and excludes merchant and place resolution. Do not pool those timings.
