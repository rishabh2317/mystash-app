# Find parity audit · 29 December 2026

[P0 implementation and verification follow-up](video-v2.md#p0-follow-up-to-the-parity-audit) · This audit records the pre-fix state.

**Release decision — hold the refined default.** Keep the existing rollout unchanged during review. A controlled comparison reproduced a lost product, and a second replay showed how an empty result can reach the shared extraction cache. The final history integration check is also red on the original revision. Staging readiness alone cannot close either gap.

[Execution and dependency map](find-audit-map.md) · [Evidence and reproduction](find-audit-evidence.md) · [Changed files, interfaces and database references](find-audit-index.md) · [Earlier extraction-only benchmark](refined-p0-results.md)

## Scope and standard of proof

| Reference | What it represents |
|---|---|
| `a60ef994962d74c5800ccc578915c82b5e91b04c` | Original pushed tree. GitHub returned this for `refs/heads/codex/creator-affiliate-first`. Direct parent of the first refined commit. Contains the original Find including the previous placeholder work. |
| `c081de8` | First refined commit. The staging launch definitions point at a build byte-for-byte equal to this commit's compiled backend. |
| `57add3ace8d42f76531483088a15ede166c7505a` | Audited local refined application before these documents. Two commits above baseline. No remote refined ref returned by the same lookup. |
| Other worktrees | Excluded the abandoned v2 experiment, UI worktree and develop. A request pinned to v1 in the refined executable still runs shared changes. |

The application diff spans 61 files, 14 added and 47 modified, with 2,361 insertions and 128 deletions. No deleted files. No app, native module or Creator implementation file changed. Shared API startup, extraction, price mapping and product intelligence code can affect other surfaces. No Creator publishing canary was run.

**Evidence labels** — Reproduced means controlled execution during this audit. Static means a reachable path in the pinned code. Configured means reconstructed launch settings. Historical means earlier artifacts, sometimes from intermediate builds. Live means a current read-only probe. Unknown means there is no adequate observation. Each describes a separate question.

## Prioritized findings

Locations below are relative to `backend/src` unless marked otherwise. Priorities are recommendations for this release.

| Severity | Location (file:line) | Finding |
|---|---|---|
| P0 | stages/findRouting.ts:225 | **Reproduced regression.** A restaurant caption removes a deliberately featured, visually described dress without a model in the combined scope. Original and refined v1 retain it. A named brand alone can also fail if the full visual title is absent from the caption. |
| P0 | stages/progressiveExtract.ts:675 | **Reproduced false completion.** Venue-only routing disables generation of visual search leads. With a full frame sample, silent audio and zero venue matches, “Food spots in Paris” produced zero results, both branches satisfied and a cache write. The identical footage without that caption retained a searchable dress. See lines 684–711. |
| P0 | stages/progressiveExtract.ts:422 | **Static omission risk.** A sourced list can settle the entire request before video inspection. A named model proves identity support, not that every featured item is listed. The earlier metadata fast path was valuable, but the new coverage record can certify both branches without independent coverage evidence. Optional recovery remains conditional. |
| P0 release verification | user-import/find/queryService.ts:56 | **Inherited verification failure.** Both disposable databases fail the final history integration at `scripts/findReadinessIntegration.cjs:103`. The scratch schema lacks the indexed overload. The adapter does not reproduce PostgREST's missing-signature code. Synthetic staging history returned HTTP 200. This does not establish a live outage. |
| P0 release verification | scripts/checkFindReady.ts:9 (backend) | **Live build mismatch.** The check passed with an older worker. The test does not compare a running revision to the release target. No device-to-Stash run proves the final commit. |
| P1 | stages/progressiveExtract.ts:468 | **Reduced evidence.** In v2 the ancillary Vision allowance for a venue route is three OCR frames and zero logo frames. Other routes get two OCR frames and one logo frame. First-pass sampling can exhaust this before later frames arrive. V1 sent all selected frames to enabled OCR and logo providers. No measured recall delta. |
| P1 | stages/progressiveExtract.ts:521 | **Static routing inconsistency.** The Gemini exit count uses places or products according to the original topic. A title without venue terms and a places-only visual result in combined scope can trigger local download even when all stops were seen. A mixed list has no per-branch expected count. |
| P1 | stages/findVideoPolicy.ts:37 | **Coverage accounting risk.** When satisfied flags exist they take precedence over window and decline counters. The Gemini success path checks clip length and count but does not require all earlier text windows to have succeeded. A partial text pass can disappear from the final status. |
| P1 | providers/video/geminiFindVideo.ts:250 | **Reproduced replay boundary.** A receipt stores observations per import without inspected seconds, branch set or policy revision. Replay validates against the current limit. A 90-second observation is out of range after switching to a 60-second policy. A replay also cannot trigger the fresh incomplete-clip download path at progressiveExtract.ts:523. |
| P1 | product-intelligence/budget.ts:35 | **Bounded coverage.** Fair sharing improves the five-item case, but only six uncached reads of each kind fit in a Find. The eight-item test gives the last two zero. Discovery must remain available. A 32-row extraction limit does not imply 32 resolved offers. |
| P1 | content-source/processing/ContentSourceProcessor.ts:337 | **Inherited behavior.** A bound product without an HTTP image can fail the product branch after preserving cards. A display-time photo recovered later does not clear the recorded failure. A URL prefix check does not verify delivery. |
| P1 | product-observation/representativeImage.ts:10 | **Configured gap.** No reusable product image hosts were set in either reconstructed launch profile. The new approved-thumbnail path cannot explain the five merchant images. Also the official venue host allowlist was empty. The Commons path is independently gated. |
| P1 | place/photos/PlacePhotoService.ts:60 | **Existing dependency.** Resolved photo reads require a Google provider identity. Simply adding a non-Google resolver would strand those photos. Lead display and public Stash are separate consumers to verify. |
| P1 | index.ts:102 | **Shared availability risk.** The new metering and coverage prerequisites in user-import/find/schema.ts:7 run under a global readiness gate. A missing RPC in both/v2 mode can block downstream routes including Creator. Readiness probes the RPC, not a write of the new column. |
| P1 | content-source/processing/ContentSourceResolutionService.ts:175 | **Control drift.** Fairness is applied to video work without a v2 check. Prompt, parser, price, lease and photo changes also cross version boundaries. A flag rollback cannot reproduce the original binary. |
| P2 | content-source/processing/ContentSourceProcessor.ts:332 | **Metric limitation.** Photo counters cover stored HTTP strings for this worker path. They miss the authorized read-time fallback, client render failures, lead-only images and other reuse paths. |

## What was missed in earlier reviews

- Wikipedia geosearch, licensed Commons lookup, author and licence checks, stored venue media and an explicit Google photo action already exist. A normal image miss does not automatically purchase a Google photo. There is no general Wikipedia place-detail lookup in the inspected path.
- Product photos have separate merchant, catalog, model-reference, representative and private-image paths. A visible shopping action is insufficient proof of either a binding or a rendered photo.
- The refined runtime already has database reuse, progressive branch persistence, partial recovery, separate price and token accounting, and session-aware photo handling. The open-data benchmark is offline. It adds no production provider.
- The four-video comparison measured selected replays using a temporary extension to the comparison runner. The checked-in runner excludes merchant and place resolution. Previous totals included changing cache states and a failed original sneaker attempt. They cannot establish an accuracy or latency improvement across the population.
- The previous five-photo result established URL availability at resolution time. The last resolver output contains five URLs. Earlier HTTP checks covered a different Nothing asset and later checks sampled cached Bose and Nothing entries. No per-card final pixel/render proof was retained.

## Decision gates before a default change

1. Preserve supported visual findings when captions conflict. Replay the negative controls in the evidence file alongside a genuine café-only clip, an incidental outfit, a mixed clip and a caption-only complete catalog. Require traceable reasons for suppression, and separate branch completeness from identity. Keep explicit product-only and place-only privacy boundaries.
2. Prevent disputed empty coverage from being marked complete or reused. Exercise exhausted budgets, partial transcripts, long-clip receipts, changed intent, old caches, timeouts and delayed recovery. Require prior successful results to survive retry with no duplicate debit or save.
3. Make the integrated history suite pass with the deployed SQL signatures and test the old-signature fallback separately. Verify the complete migration sequence on a disposable fresh database and an upgrade copy. Include shared API health and Creator smoke checks.
4. Verify the actual API, worker, database and optional regional function revisions together. Use isolated test accounts for fresh imports, repeat imports, same source from two users, private capture, interrupted work, Stash removal/restore and deletion. Check offline delivery, image retry, deep links, notifications, wallet settlement and access boundaries on Pixel and iOS.
5. Label truth by timestamp, model/variant and venue/branch before comparing. Record per-branch recall, false matches, searchability, uniquely rendered photos, p50/p95, cache state, queue delay, billed units and retry cost. Preserve failures in the denominator. Compare the original build separately from the refined v1 policy. Measure both cold and warm traffic before choosing rollout percentages.

No application, configuration, schema, deployment, provider subscription or routing change was made for this audit. No new media imports or paid provider calls were requested. P1 items above describe future work.
