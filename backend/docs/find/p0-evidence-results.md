# Find P0 evidence reconciliation · 29 December 2026

Base 9181576 on codex/find-v2-refined. The original reference is a60ef994962d74c5800ccc578915c82b5e91b04c. This is a backend evaluation. No deployment, device run, wallet charge, or durable user attachment was part of the replay.

## Decision

Keep both versions available for evaluation. Hold a default rollout. Three headphone identities survived the latest pass, but the live merchant evidence did not support offers. The promotional caption fallback on Roadster was expensive and produced overlapping leads. More candidates alone do not demonstrate better accuracy.

The original Gemini request is the reference for default extraction. V2 preserves its separate venue scope and can extend one-frame-per-second product coverage when budget permits. Reconciliation keeps distinct spoken names searchable, uses a compatible visible mark to constrain merchant lookup and retains the product page checks. Unsupported spoken generations stay in discovery. Existing recovery uses timestamp cues within the frame quota. Dense v2 frame batches can consume a higher output token limit. No new provider was added.

## Six original Pixel links

Saved v1 and prior v2 paired runs are compared with isolated live India replays on the same inputs. Corrected uses the latest run per video, including the targeted device reruns for 2, 5 and 6. The final change explicitly isolated the default v1 parser and left the v2 replay behavior unchanged. The harness used the extraction, resolution and offer decision paths. Different provider responses, caches and cooldowns affect comparisons. Time includes resolution. Product and place counts include possible matches and repeats. Photos count product image fields, without checking visual correctness. Actions count returned merchant actions, including any repeated domains. Gross USD uses recorded provider rates without free-tier adjustments.

| Video | Policy | Products / places (resolved) | Photos | Actions | Seconds | Tokens | Gross USD |
|---|---|---:|---:|---:|---:|---:|---:|
| 1 Statik | v1 | 1 / 0 (0) | 1 | 3 | 8.82 | 1,814 | 0.00039620 |
| 1 Statik | prior v2 | 1 / 0 (0) | 1 | 3 | 9.51 | 1,934 | 0.00030871 |
| 1 Statik | corrected | 1 / 0 (0) | 1 | 3 | 8.26 | 1,801 | 0.00024221 |
| 2 Headphones | v1 | 3 / 0 (0) | 0 | 0 | 52.65 | 17,479 | 0.03672616 |
| 2 Headphones | prior v2 | 2 / 0 (0) | 0 | 0 | 28.99 | 9,108 | 0.00971337 |
| 2 Headphones | corrected | 3 / 0 (0) | 3 | 0 | 16.31 | 10,994 | 0.00227428 |
| 3 Koramangala | v1 | 3 / 1 (0) | 0 | 0 | 49.78 | 15,773 | 0.04558480 |
| 3 Koramangala | prior v2 | 0 / 2 (1) | 0 | 0 | 18.70 | 4,574 | 0.01963774 |
| 3 Koramangala | corrected | 7 / 3 (1) | 0 | 0 | 48.39 | 14,184 | 0.03629194 |
| 4 Roadster | v1 | 1 / 0 (0) | 0 | 0 | 10.11 | 1,957 | 0.00019570 |
| 4 Roadster | prior v2 | 1 / 0 (0) | 0 | 0 | 9.91 | 2,122 | 0.00024377 |
| 4 Roadster | corrected | 3 / 0 (0) | 0 | 0 | 59.35 | 20,810 | 0.01552919 |
| 5 Creator mic | v1 | 3 / 0 (0) | 0 | 0 | 61.53 | 19,528 | 0.03467538 |
| 5 Creator mic | prior v2 | 3 / 0 (0) | 2 | 6 | 57.09 | 13,607 | 0.00699756 |
| 5 Creator mic | corrected | 7 / 0 (0) | 0 | 0 | 51.68 | 14,907 | 0.00874596 |
| 6 Five mics | v1 | 3 / 0 (0) | 0 | 0 | 48.41 | 17,551 | 0.03678596 |
| 6 Five mics | prior v2 | 6 / 0 (0) | 2 | 6 | 52.31 | 14,604 | 0.00590470 |
| 6 Five mics | corrected | 5 / 0 (0) | 2 | 1 | 48.17 | 12,772 | 0.00416194 |

| Six videos | Sum of durations (s) | Tokens | Gross USD |
|---|---:|---:|---:|
| Original v1 | 231.295 | 74,102 | 0.15436420 |
| Prior v2 | 176.515 | 45,949 | 0.04280585 |
| Corrected | 232.152 | 75,468 | 0.06724552 |

All 15 new replay receipts total 182,501 tokens and $0.15317367 gross, including two six-video passes ($0.06663150 and $0.07135999) and three targeted reruns ($0.01518218). No unpriced events reported. The corrected subset is included in that total. These are estimates, excluding local compute and earlier paired runs.

## Evidence and limitations

1. Statik 360 Pro stayed on metadata with Amazon India, Statik and Tanotis actions.
2. JLab JBuds Lux ANC, AirPods Max 2 and Sennheiser Momentum 5 Wireless survived the latest Gemini pass. All three had photo fields. Merchant results were low score with cache hits. An earlier pass also returned Momentum 4 and omitted the AirPods generation. With saved original Gemini observations and controlled matching page evidence, JLab and Sennheiser qualified. The AirPods observation lacked independent Apple confirmation. Controlled pages demonstrate gate behavior only.
3. Koramangala resolved Maven Kitchen once. A repeated venue, an unresolved Amwatsuri lead and incidental clothing show remaining noise. No official venue photo was reported.
4. Roadster went to frames. Two flip-flop labels overlapped and a two-strap sandal was also proposed. No merchant action justified the extra latency on this run.
5. Partial coverage. A visible DJI Mic Mini 2 label conflicted with the shorter family name. Both remained searchable. Earlier passes returned Hollyland, which was missing on the final pass. Apparel and generic microphone leads inflated the count.
6. Partial coverage. AT2020, X1 A, LCT 240 Pro, P220 and B-1 were returned. Only P220 had a ready action. AT2020 was pending. An earlier run said C-1 instead of B-1. The fifth identity remains uncertain.

## Regression checks

From backend, run npm run typecheck, npm run build, npm run find:parity and npm run find:worker-check. The parity script checks 36 cases and compares default Gemini requests in three scopes to the pinned archive. The isolated Redis worker check passed 20 tests. The non-integration backend suite passed 1,650 tests.

```sh
node --import tsx --test --test-concurrency=3 $(find src -name '*.test.ts' ! -name '*.integration.test.ts')
```

See src/stages/findReconciliation.test.ts for deterministic observations, conflicting variants, missing corroboration, lookup expectations and page controls. Live captures and credentials remain outside the repository.
