# Create ingestion and publication architecture

**Baseline:** deployed commit `42d0c7df1ce9e067187c10725b76d6e4fd544309`, verified 13 November 2026. See [backend architecture](README.md) for runtime, shared providers and deployment evidence; see [Find](FIND_EXTRACTION.md) for the separate personal-import pipeline.

## 1. Purpose and scope

Create turns a supported creator source into a reviewable collection draft and publishes only after creator intent and backend eligibility checks. It supports automatic product extraction and explicit merchant-product links. It is not Find with a different screen: it has its own orchestrator, draft tables, review states and publication boundary.

The current source-ingestion pipeline is product-focused. Find's `includePlaces` extraction/resolution path must not be assumed to run inside the creator orchestrator. Other place/collection capabilities elsewhere in the repository do not establish automatic Create venue extraction.

## 2. Entry paths

| Entry | Purpose | Main implementation |
|---|---|---|
| `/ingest` | Start supported source-video extraction and produce creator drafts | `index.ts` → queue → `stages/orchestrator.ts` |
| `/ingest/manual` | Use 1–5 supplied product-page URLs against a supported source video | `index.ts` → `manualIngest.ts` |
| `/ingest/:ingestId/products` | Add product data/links to an existing ingestion under its validation/ownership rules | `index.ts` |
| `/ingest/:ingestId/resolve-unresolved` | Revisit eligible unresolved drafts | `index.ts` → Product Intelligence |
| `/publish` | Validate and publish creator-reviewed content | `handlePublishIngest` and `publishResolveDrafts.ts` |
| Creator library sync | Obtain connected-account/library source metadata | `creator-library/`; queue consumer is separate from extraction |

Create Studio remains a single-page UI. Its product-link entry supports one field by default, optional additional fields up to five, per-field validation and removal while retaining at least one field. The backend retains the array-based API and independently normalizes input. UI field management does not create five jobs or five services.

Source: [index.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/index.ts), [manualIngest.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/manualIngest.ts).

## 3. Automatic source ingestion sequence

```mermaid
sequenceDiagram
  participant Studio as Create Studio
  participant API as Express ingest API
  participant DB as PostgreSQL
  participant Q as ingest-pipeline
  participant O as Creator orchestrator
  participant P as Shared providers/resolver
  Studio->>API: Authenticated source URL
  API->>DB: Validate and create/reuse ingest request
  API->>Q: Stable ingest job
  API-->>Studio: Ingest identity/status
  Q->>O: Claim runnable request
  O->>DB: Pipeline run and cache lookup
  O->>P: Metadata then conditional visual enrichment
  P-->>O: Validated/ranked product hypotheses
  O->>DB: Draft rows, evidence and stage artifacts
  O->>P: Product/merchant resolution
  P->>DB: Update draft resolution and identity links
  O->>DB: Ready-for-review/review-required status
  Studio->>API: Review/edit and publish intent
  API->>DB: Ownership, product and publication validation
  API->>DB: Publish eligible collection state
```

The queue worker checks current request status before running. Duplicate/redelivered jobs should not restart terminal creator work indiscriminately. The Free runtime serializes heavy Create and Find extraction using the shared extraction slot even though they have separate queues. Sources: [ingestPipelineWorker.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/workers/ingestPipelineWorker.ts), [queue.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/workers/queue.ts), [orchestrator.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/stages/orchestrator.ts), [freeTestBudget.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/workers/freeTestBudget.ts).

## 4. Automatic extraction stages

### Cache and source context

`runProgressiveIngestPipeline` owns the creator workflow. It reads the ingestion request, creates an `ingest_pipeline_runs` record, builds a versioned cache key and attempts reusable video extraction evidence. Creator cache scope is separate from Find's user-import/places evidence namespace.

On a cache miss, gather supported YouTube/Instagram source context. Title/description/caption and available transcript evidence feed normalized context. Source acquisition failures are recorded distinctly from “no products.” External platform availability is not controlled by model choice.

### Stage 1: text-first reasoning

The product reasoner receives normalized source context and returns JSON product hypotheses. `ProductValidator` and ranking apply application policy. Default gate: at least one product and a maximum confidence of `0.6`; default extraction cap is 12 products per creator ingestion. These are code defaults and can be configured.

Creator reasoning uses the product prompt, not Find's video prompt that also extracts places and preserves richer discovery evidence. A successful extraction gate says the candidate evidence is sufficient to proceed; it does not grant a merchant identity or publish permission.

### Stage 2: conditional visual facts

When text evidence does not pass, the pipeline can download video, decode/store sampled frames and execute shared media understanding. OpenAI object vision, Google OCR, Google logo and OpenAI scene analysis run in parallel. The creator path uses generic object vision rather than Find video's richer attribute mode. Successful channels can survive another channel's failure.

The reasoner then receives normalized text/facts again. Raw video is not sent to OpenAI; object/scene providers receive frame images and the reasoner receives their normalized outputs. The frame-count defaults and model budgets are documented in the [shared provider catalogue](README.md#7-providerservice-catalogue-and-rationale).

### Stage 3: bounded additional evidence

If needed, sample/analyze additional frames, merge evidence, reason, validate and rank again. Reuse earlier facts rather than restarting every successful provider. Final extraction state and artifacts support review/diagnosis even if merchant resolution cannot produce a publishable product.

Sources: [orchestrator.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/stages/orchestrator.ts), [gate.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/stages/gate.ts), [pipelineConfig.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/config/pipelineConfig.ts), [productReasoner.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/prompts/productReasoner.ts), [ProductValidator.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/products/ProductValidator.ts), [CompositeMediaUnderstanding.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/media/CompositeMediaUnderstanding.ts).

## 5. Explicit product URLs: separate deterministic entry

`/ingest/manual` requires authenticated, verified-email access. The source URL must be a supported YouTube/Instagram video form accepted by the route. `product_urls` must be an array. The backend trims fields, ignores non-string/empty/unparseable/non-HTTP(S) values, removes URL fragments, deduplicates normalized URLs and requires 1–5 surviving URLs. The frontend's stricter individual validation complements this server behavior.

`createManualIngest` can reuse an existing eligible ingestion for the same creator/source. Otherwise it enriches the supplied merchant URLs in parallel using `MerchantEnrichmentService` with `TavilyMerchantExtractor`, rejecting incomplete cache reuse for this entry path. It creates drafts from successful metadata, runs Product Intelligence and synchronizes collection draft state. This is not a request to infer products from video pixels.

### Existing partial-failure semantics

- A URL returning an enrichment failure is collected in `failedProductUrls`; other successful URLs continue.
- If all URL enrichment results fail, the operation throws an actionable error instead of creating an apparently successful empty collection.
- If at least one succeeds, successful drafts are retained and failed URLs are returned for review.
- Downstream Product Intelligence/collection synchronization have their own error handling; product extraction, identity resolution and collection synchronization are separate outcomes.
- Reusing an existing ingestion can return its existing state rather than re-enriching every newly entered URL as an unrelated fresh ingestion.

The multi-field UI restored this existing contract; it did not add transactional all-or-nothing processing, alter merchant enrichment or add automatic publish behavior. Source: [manualIngest.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/manualIngest.ts).

## 6. Shared product resolution, creator policy

The shared Product Intelligence factory composes catalog repository/service, normalizer, specificity scoring, configured search provider, enriched PDP strategy, merchant enrichment, draft update/history and country-offer service.

The creator resolver can reuse known catalog identity and follows creator promotion/review rules on a miss. This differs from Find's non-promoting import mode. A draft may remain unresolved/review-required rather than being forced into a verified catalog entry. Direct merchant URLs still need page-type, identity, variant and field-trust checks.

Resolution steps:

1. Load eligible ingestion drafts and derive normalized identity plus the creator's shopping country.
2. Reuse compatible catalog/merchant evidence where safe.
3. Use specificity/evidence to decide candidate search and enrichment.
4. Qualify accepted product pages and preserve model/variant matching.
5. Select suitable local offers with accepted international fallbacks.
6. Update draft resolution status, catalog links, merchant evidence and history.
7. Keep unresolved/ambiguous products reviewable; publish validation remains a later boundary.

The resolver uses the ingestion owner's profile country at resolution time through `ingestMerchantCountry`. Queue jobs carry ingestion identity, not a universal immutable country snapshot. A country preference change can affect later resolution; this is relevant when reproducing queued/retried work. The shared country policy and offer cache prevent duplicating product identity per country.

Sources: [index.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/product-intelligence/index.ts), [factory.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/product-intelligence/factory.ts), [ProductResolver.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/product-intelligence/resolver/ProductResolver.ts), [merchantCountry.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/product-intelligence/merchantCountry.ts), [CountryOfferService.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/shopping/CountryOfferService.ts).

## 7. Merchant evidence and provider rationale

| Service | Why used in Create | What it does not establish by itself |
|---|---|---|
| Source metadata / yt-dlp | Acquire creator source context and media | Ownership approval or product identity |
| FFmpeg | Extract timestamped pixels for conditional visual stages | Brand/model truth |
| OpenAI vision and scene | Convert pixels into object/scene facts | Confirmed product offer or stock |
| Google OCR and logo | Ground visible text/logo evidence | Exact variant without supporting evidence |
| OpenAI reasoner | Structured product hypotheses from combined facts | Publish eligibility |
| Serper or configured Google CSE | Retrieve candidate product/merchant pages | That a result is a real PDP or exact match |
| Tavily merchant extraction | Obtain usable merchant-page content/metadata | Trustworthy price/currency without page evidence and validation |
| OpenAI merchant parser | Structure difficult merchant text after simpler parsing | Invented model, price, stock or regional URL |
| Catalog service | Reuse canonical product identity | Suitability of every stored offer for the current country |
| CountryOfferService | Selectively obtain/reuse country-appropriate accepted offers | Permission to rewrite merchant URL country strings |
| Affiliate/redirect services | Preserve supported merchant attribution and safe redirect behavior | A discovery/search link becoming a confirmed offer |

All four active OpenAI call sites default to Luna with low reasoning under the shared compatibility helper. No extra agent, extraction stage or model call was added just to generate fallback search links. AI Review is a separate Gemini-grounded product feature and queue, not the creator extraction reasoner. See [provider contracts](README.md#active-openai-contracts).

## 8. Draft review and publishing boundary

Creator ingestion finishes in review-oriented states such as `ready_for_review` or `review_required`; cache reuse is also a pipeline result. These are not the same status model as Find's processing/completed/attention SQL projection. Successful extraction can still require creator action.

The creator can review products, correct metadata, add links and resolve eligible unresolved rows. Publication goes through `/publish`, which validates the current creator/request and resolves eligible draft product references under publication rules. `publishResolveDrafts.ts` is a key guard: raw model URLs and unresolved identity cannot bypass verified product/merchant constraints simply because a UI calls publish.

Collection/publication state is separate from extraction artifacts. A stored frame or a candidate draft is not automatically public feed content. Real collection reels and Find source videos also retain different provenance in Product Page playback.

Sources: [index.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/index.ts), [publishResolveDrafts.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/publishResolveDrafts.ts), [orchestrator.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/stages/orchestrator.ts).

## 9. Data, traceability and caches

| Data | Operational role |
|---|---|
| `ingest_requests` | Source, owner and ingestion lifecycle |
| `ingest_draft_products` | Editable product candidates and resolution links/state |
| `ingest_pipeline_runs` | Pipeline version, completed stages, final stage and summary |
| `ingest_stage_artifacts` | Stage inputs/outputs, metadata and provider/token provenance |
| `ingest_frame_assets` | Frame index/timestamp/storage references |
| `ingest_extractions` | Recorded extraction outcome/provenance |
| `video_extraction_cache` | Source evidence reusable under pipeline/provider/context versions |
| Merchant/search/country offer caches | Reduce repeated external discovery/page work while preserving identity and country boundaries |
| Collections/publication records | Creator content state after review/publication checks |

Use ingest ID + trace ID to join API acceptance, queue execution, pipeline run, artifacts, product resolution and publish failure. Log model **returned name** and available token details when comparing experiments; requested env configuration alone is insufficient. Stage durations exclude some queue/transport time, so do not sum selected model timings and label that the full user latency.

Sources: [stageArtifacts.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/services/stageArtifacts.ts), [extractionCache.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/services/extractionCache.ts), [orchestrator.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/stages/orchestrator.ts), [openaiCompletion.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/pipeline/openaiCompletion.ts).

## 10. Failure and recovery model

- Invalid source/input: reject at API validation rather than enqueue impossible work.
- Source access failure: record acquisition failure; retries cannot guarantee bypass of platform restrictions.
- One media-understanding provider failure: retain successful channels and continue according to stage policy.
- Weak extraction: produce review-required state rather than claim a verified product.
- Product/merchant ambiguity: preserve draft review; never substitute a merely similar variant as exact.
- Manual URL partial failure: retain successful URL results and report failures; all-failed input returns an error.
- Queue redelivery: check request state and stable job identity; database writes must tolerate repetition.
- Publish failure: keep the eligibility boundary intact; do not mark extraction success as published success.

Default creator queue retry is three attempts with exponential backoff starting at four seconds. Provider retry layers can add calls within an attempt. Dedicated background resolution and AI Review queues have independent lifecycles. No notification/analytics rule requires another paid process for each queue or calculation.

## 11. Current limits and validation priorities

The creator path is product-focused and does not inherit Find's automatic place branch or full rich-attribute handling. A gate can accept a generic but confident product candidate before precise identity is established. Manual ingestion reuse and per-URL failures need to be considered when testing repeated submissions. Merchant sites and public video platforms can block access. Free-runtime resource sharing can delay work even when providers are fast.

For changes, cover 1/2/5 manual links, optional blanks, duplicates, invalid schemes, removals, partial/all failures and existing-ingest reuse; cache versioning; product specificity and exact variants; country preference changes/cached local misses; affiliate attribution; unresolved review; and publish rejection/acceptance. Use existing unit/regression fixtures, database integration/security checks for schema changes and controlled end-to-end runs for external providers.

This documentation task did not rerun extraction, mutate drafts, publish content or deploy anything. The baseline is code verified against the live revision, with operational uncertainties explicitly separated from implemented behavior.
