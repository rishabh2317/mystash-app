# Nine-video Find comparison

The input set matches the nine saved Pixel Finds. All archived backend source blobs were checked against Git commit `a60ef994962d74c5800ccc578915c82b5e91b04c`. Each version used its own extractor, mapper, limit, product resolver, merchant qualification and metering. The isolated runner bypassed extraction cache, upload and wallet admission. Normal merchant caches remained available. The two runs shared staging providers and could overlap, so timing and cache hits vary.

Counts are product candidates after the import limit, place mentions before place resolution, photo candidates and offer actions. They do not measure unique identities, verified place accuracy or image decode success. V1 counts candidate image hints. V2 counts catalog and verified merchant images plus model references, a stricter check. No saved user products were replaced. Time excludes app navigation, queueing and persistence.

| Video | Version | Products | Places | Photos | Offers | Seconds | Recorded tokens | Gross USD |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| 1 Five watches | v1 | 3 | 0 | 0 | 0 | 44.0 | 15379 | 0.033955 |
| 1 Five watches | v2 | 6 | 0 | 0 | 0 | 30.1 | 5945 | 0.011177 |
| 2 Ten affordable watches | v1 | 3 | 0 | 0 | 0 | 26.5 | 3878 | 0.007214 |
| 2 Ten affordable watches | v2 | 10 | 0 | 2 | 2 | 20.4 | 3850 | 0.006167 |
| 3 Instagram watches | v1 | failed | — | — | — | 54.5 | 20206 | 0.037935 |
| 3 Instagram watches | v2 | 11 | 0 | 2 | 3 | 70.3 | 18943 | 0.016654 |
| 4 Statik cable | v1 | 1 | 0 | 1 | 3 | 6.5 | 1644 | 0.000207 |
| 4 Statik cable | v2 | 1 | 0 | 1 | 3 | 6.8 | 1666 | 0.000185 |
| 5 Headphones | v1 | 3 | 0 | 0 | 0 | 49.5 | 18221 | 0.037110 |
| 5 Headphones | v2 | 4 | 0 | 0 | 3 | 11.8 | 10989 | 0.004568 |
| 6 Koramangala dining | v1 | 3 | 1 | 0 | 0 | 65.0 | 22140 | 0.038789 |
| 6 Koramangala dining | v2 | 0 | 2 | 0 | 0 | 16.0 | 4528 | 0.000422 |
| 7 Roadster | v1 | 1 | 0 | 0 | 0 | 8.1 | 2047 | 0.000238 |
| 7 Roadster | v2 | 2 | 0 | 0 | 0 | 33.7 | 11013 | 0.010816 |
| 8 Creator microphones | v1 | 3 | 0 | 0 | 0 | 54.8 | 19945 | 0.034961 |
| 8 Creator microphones | v2 | 8 | 0 | 0 | 0 | 49.6 | 15929 | 0.009230 |
| 9 Beginner microphones | v1 | 3 | 0 | 0 | 0 | 50.6 | 18921 | 0.037625 |
| 9 Beginner microphones | v2 | 4 | 0 | 2 | 3 | 38.8 | 13079 | 0.007671 |

v1 completed 8/9 with 122,381 tokens and USD 0.228034 recorded provider cost including failures. Unpriced external receipts totaled 0.

v2 completed 9/9 with 85,942 tokens and USD 0.066892 recorded provider cost including failures. Unpriced external receipts totaled 0.

## Findings

- The baseline mapper threw on a numeric price for the Instagram watch video. V2 still reported overlapping Boderry rows. Treat the action count as an upper bound.
- The first watch clip used 15 v2 page reads without a verified photo. More requests did not establish a model. The verified catalog lookup and authorized representative image paths remain separate from shopping eligibility.
- The dining reel produced two place mentions on v2. There was no place resolution in these comparisons.
- All eight microphone candidates in video 8 were held for insufficient or conflicting evidence. The two DJI generations cannot safely be conflated.
- Device display and live provider runs are separate. The temporary Expo view consumes the recorded comparison summaries and cannot exercise purchase or save actions.

## Outcomes per candidate

The following counts are admitted external searches and page reads for v2. Cached and shared responses can provide results without a new request. Photo reasons describe the catalog or evidence gap, not network image decoding.

### 1 Five watches

v1 — Watch, Sonata Poze Watch, Casio Watch

v2 — Wristwatch, watch, silver metal watch, brown leather watch, leather watch, black mesh watch

|V2 candidate|Searches|Reads|Outcome|Photo|
|---|---:|---:|---|---|
| Wristwatch | 0 | 0 | insufficient_specificity | no_model_reference |
| watch | 3 | 3 | missing_expected_model | no_model_reference |
| silver metal watch | 0 | 0 | brand_conflict | no_model_reference |
| brown leather watch | 2 | 4 | missing_expected_model | no_model_reference |
| leather watch | 0 | 4 | missing_expected_model | no_model_reference |
| black mesh watch | 3 | 4 | accessory_or_alternative | no_model_reference |

### 2 Ten affordable watches

v1 — Casio EFV-150, Casio EFR-526, Casio Beside BMS-300D

v2 — Casio EFV-150, Casio EFR-526, Casio Beside BMS-300D, Timex Expedition Tonneau, Titan Stellar 3, Timex Q Continental Day/Date, Citizen BI-5120, Alba Automatic, Alba Planet Series, Vostok East

|V2 candidate|Searches|Reads|Outcome|Photo|
|---|---:|---:|---|---|
| Casio EFV-150 | 2 | 0 | created_unverified_empty_search | no_verified_catalog_photo |
| Casio EFR-526 | 2 | 0 | brand_conflict | no_verified_catalog_photo |
| Casio Beside BMS-300D | 0 | 1 | brand_conflict | no_verified_catalog_photo |
| Timex Expedition Tonneau | 0 | 1 | qualified | available |
| Titan Stellar 3 | 0 | 4 | not_product_destination | no_verified_catalog_photo |
| Timex Q Continental Day/Date | 0 | 0 | created_unverified_empty_search | no_verified_catalog_photo |
| Citizen BI-5120 | 1 | 0 | brand_conflict | no_verified_catalog_photo |
| Alba Automatic | 0 | 1 | qualified | available |
| Alba Planet Series | 0 | 0 | unsafe_destination | no_verified_catalog_photo |
| Vostok East | 0 | 0 | brand_conflict | no_model_reference |

### 3 Instagram watches

v1 — failed

v2 — Wristwatch, Casio G-Shock G82100 Classic, Boderry Voyager, Timex dress watch, Casio Edifice AFR watch, Wristwatch with mesh strap and additional grey strap, Braun minimalist wristwatch, Casio G-Shock GA-2100, Boderry Voyager field watch, Casio Edifice chronograph watch, black and white short-sleeved green plaid button-up shirt

|V2 candidate|Searches|Reads|Outcome|Photo|
|---|---:|---:|---|---|
| Wristwatch | 0 | 0 | insufficient_specificity | no_model_reference |
| Casio G-Shock G82100 Classic | 3 | 0 | brand_conflict | no_verified_catalog_photo |
| Boderry Voyager | 1 | 2 | qualified | available |
| Timex dress watch | 0 | 0 | exact_style_unconfirmed | no_verified_catalog_photo |
| Casio Edifice AFR watch | 1 | 0 | brand_conflict | no_model_reference |
| Wristwatch with mesh strap and additional grey strap | 0 | 0 | insufficient_specificity | no_model_reference |
| Braun minimalist wristwatch | 3 | 4 | not_product_destination | no_verified_catalog_photo |
| Casio G-Shock GA-2100 | 0 | 0 | exact_style_unconfirmed | no_verified_catalog_photo |
| Boderry Voyager field watch | 0 | 1 | qualified | available |
| Casio Edifice chronograph watch | 0 | 0 | not_product_destination | no_verified_catalog_photo |
| black and white short-sleeved green plaid button-up shirt | 0 | 0 | visual_identity_unconfirmed | no_model_reference |

### 4 Statik cable

v1 — Statik 360 pro

v2 — Statik 360 Pro

|V2 candidate|Searches|Reads|Outcome|Photo|
|---|---:|---:|---|---|
| Statik 360 Pro | 0 | 4 | qualified | available |

### 5 Headphones

v1 — Sennheiser Momentum Wireless Headphones, Apple AirPods Max 2, JBuds Lux ANC

v2 — MOMENTUM 4 wireless headphones packaging, JLab JBuds Lux ANC, AirPods Max 2, Sennheiser MOMENTUM 5 Wireless

|V2 candidate|Searches|Reads|Outcome|Photo|
|---|---:|---:|---|---|
| MOMENTUM 4 wireless headphones packaging | 0 | 0 | generation_conflict | no_verified_catalog_photo |
| JLab JBuds Lux ANC | 0 | 3 | qualified | no_verified_catalog_photo |
| AirPods Max 2 | 0 | 0 | unconfirmed_clip_identity | no_model_reference |
| Sennheiser MOMENTUM 5 Wireless | 0 | 0 | unconfirmed_clip_identity | no_model_reference |

### 6 Koramangala dining

v1 — Striped Knitted Polo Sweater, Cooktop, Striped Knit Polo Sweater, Maven Kitchen

v2 — Maven's Kitchen, Amwatsuri


### 7 Roadster

v1 — Roadster Flip Flop For Men

v2 — Roadster Flip Flop For Men, Roadster Flip Flop

|V2 candidate|Searches|Reads|Outcome|Photo|
|---|---:|---:|---|---|
| Roadster Flip Flop For Men | 0 | 0 | unconfirmed_caption | no_verified_catalog_photo |
| Roadster Flip Flop | 3 | 4 | not_product_destination | no_verified_catalog_photo |

### 8 Creator microphones

v1 — Metal-Link Bracelet Watch, Casual Shirt, DJI MIC MINI 2

v2 — DJI Mic Mini, Hollyland Microphone, Short-sleeved collared shirt, Microphone on stand, Wristwatch, DJI Mic Mini 2, blue dark navy shirt, blue short-sleeved collared dark navy shirt

|V2 candidate|Searches|Reads|Outcome|Photo|
|---|---:|---:|---|---|
| DJI Mic Mini | 0 | 0 | generation_conflict | no_verified_catalog_photo |
| Hollyland Microphone | 0 | 0 | unconfirmed_audio_model | no_model_reference |
| Short-sleeved collared shirt | 0 | 0 | unconfirmed_audio_model | no_model_reference |
| Microphone on stand | 0 | 0 | unconfirmed_audio_model | no_model_reference |
| Wristwatch | 0 | 0 | unconfirmed_audio_model | no_model_reference |
| DJI Mic Mini 2 | 0 | 0 | exact_style_unconfirmed | no_verified_catalog_photo |
| blue dark navy shirt | 0 | 0 | visual_identity_unconfirmed | no_model_reference |
| blue short-sleeved collared dark navy shirt | 0 | 0 | visual_identity_unconfirmed | no_model_reference |

### 9 Beginner microphones

v1 — Acoustic Guitar, Audio-Technica AT2020 Condenser Studio Microphone, Acoustic Guitar

v2 — Audio-Technica AT 2020, SE Electronics X1A, Lewitt LCT 240 Pro, AKG P220

|V2 candidate|Searches|Reads|Outcome|Photo|
|---|---:|---:|---|---|
| Audio-Technica AT 2020 | 2 | 4 | missing_page_brand | no_model_reference |
| SE Electronics X1A | 1 | 4 | missing_page_brand | no_model_reference |
| Lewitt LCT 240 Pro | 0 | 2 | qualified | available |
| AKG P220 | 0 | 2 | qualified | available |

## Follow-up and limits

The Pixel displayed all nine paired summaries in a temporary read-only Expo screen. These are server replays, without submitting eighteen new imports or charging the app wallet. The normal saved screens use existing results. This does not establish new-result fan-out, product image decoding or fresh purchase navigation for both builds.

Two additional checks followed the initial comparison.

- Video 3 took 71.9 seconds and 19,656 tokens. Five photo candidates and seven actions included repeated Boderry and Timex descriptions. Merchant action counts overstate unique offers.
- Video 8 took 55.6 seconds and 15,882 tokens. A full DJI Mic Mini 2 label on an OCR line admitted identifier-only verification. One search and four reads yielded no qualified product destination. No generation was inferred from a partial family name.

The two follow-ups cost USD 0.031988. The total for all twenty runs was USD 0.326913. The final caption suffix, bare watch, watch type and attribute checks ran in regression tests after the live runs. There was no additional full paid replay after those edits.

Build `48bc252af38a9a6185e67b4bbfd633c5` passed staging schema and worker preflight for both versions. Backend and replay script TypeScript checks and 456 targeted tests passed. Product lookup now scales to 16 searches and 24 pages for a planned eligible v2 video batch. Per candidate limits are three searches and four reads. Earlier versions and private image work retain their budgets. No new approved image hosts were configured.
