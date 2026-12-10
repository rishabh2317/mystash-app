# Mystash backend architecture — deployed baseline

**Architecture snapshot:** 13 November 2026 (Asia/Kolkata).  
**Source revision:** `42d0c7df1ce9e067187c10725b76d6e4fd544309`, branch `codex/share-v2-pilot`.  
**Deployment evidence:** Render's dashboard identified this exact revision as the last successfully deployed commit, with deployment `dep-dbqo3dtbedkc73e877vg` marked **Live** during this review. Service: `mystash-free-test`; URL: `https://mystash-free-test.onrender.com`.

This is a description of implemented architecture at that revision, not a proposal. Source links are pinned to the deployed commit. Values identified as **defaults** are code defaults, not a claim that every deployment environment variable was independently inspected. The dashboard verification establishes the live revision and Free service type; it does not prove provider credentials, queue durability, production capacity, or successful execution of every feature. No production data, infrastructure, migrations, or runtime configuration was changed to prepare these documents.

## Document map

1. **This document:** application boundaries, domain modules, deployment, storage, providers, shared product/shopping services, security and operations.
2. [Find extraction architecture](FIND_EXTRACTION.md): personal capture, shared sources, progressive video extraction, private images, places, resolution, persistence, completion and retry.
3. [Create extraction architecture](CREATE_EXTRACTION.md): creator ingestion, manual product URLs, drafts, merchant resolution, review and publishing.

Read the Find and Create documents separately. Similar provider names do not mean the two entry points execute the same orchestrator or have the same publication authority.

## 1. Architectural shape

Mystash consists of an Expo/React Native mobile application and a TypeScript/Express backend. The backend is a **modular monolith**: HTTP routes compose domain services, repository interfaces and Supabase implementations. Heavy asynchronous work runs through BullMQ/Redis. PostgreSQL is the durable application record; Supabase Auth supplies identity; Storage holds media. Merchant search, merchant-page extraction, visual understanding and place resolution are external integrations behind service/provider boundaries.

```mermaid
flowchart LR
  Mobile[Expo React Native app] --> Auth[Supabase Auth]
  Mobile --> API[Express API]
  API --> DB[(Supabase PostgreSQL)]
  API --> Storage[Supabase Storage]
  API --> Redis[(Redis BullMQ)]
  Redis --> Consumers[Five queue consumers]
  Consumers --> DB
  Consumers --> Storage
  Consumers --> Media[yt-dlp and FFmpeg]
  Consumers --> Providers[OpenAI / Google Vision / Places / merchant providers]
  API --> Shopping[Product and shopping services]
  Shopping --> Providers
  DB --> PGWorkers[Notification and analytics maintenance]
  PGWorkers --> DB
```

The arrows express logical dependencies. On the current Render pilot, the API, five queue consumers, notification processing and analytics maintenance share one Node runtime. They are not separate paid servers. Code: [index.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/index.ts), [renderFreeTest.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/renderFreeTest.ts).

## 2. Mobile/backend boundary

The app owns navigation, Titanium/Nebula presentation, authenticated API calls, capture consent, native share reception and local delivery queues. It can retain pending captures when connectivity is unavailable. Backend acceptance and processing completion are separate events: accepting a URL or upload creates/attaches a Find; asynchronous extraction, persistence and Stash synchronization follow.

The app also owns creator editing and publication intent. A client-side confidence label or local draft cannot bypass backend product identity, merchant validation, ownership or publication checks. API validation is necessary even when a UI field already validates the same input.

Supabase Auth and backend bearer-token validation establish the user. Supabase service credentials remain server-side. Public product/collection retrieval, private Find media, personal Stash operations and creator writes have different access contracts; the system is not one globally public feed API. Code: [requireAuth.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/auth/requireAuth.ts), [routes.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/user-import/media/routes.ts), [publishResolveDrafts.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/publishResolveDrafts.ts).

## 3. HTTP composition and domain ownership

The composition root is `backend/src/index.ts`. It configures CORS, a 512 KB JSON body limit, analytics context, health/readiness handlers, schema readiness checks and route registration. Private media uses a dedicated upload lifecycle rather than placing large image bodies into ordinary JSON requests.

| Area | Responsibility and boundary | Implementation entry |
|---|---|---|
| User | Profiles, preferences, account-scoped actions and social relationships | `user/routes.ts` |
| Collection | Collection reads/writes and creator-facing collection behavior | `collection/routes.ts` |
| Engagement | User interactions and related event handling | `engagement/routes.ts` |
| Search | Search contracts and index abstraction | `search/routes.ts` |
| Cart/Stash | Personal saved products and membership | `cart/routes.ts` |
| Find/import | Capture acceptance, user imports, result queries, counts, retry and result membership | `user-import/routes.ts`, `user-import/find/routes.ts` |
| Private media | Upload initialization/completion and owner-scoped delivery of image variants | `user-import/media/routes.ts` |
| Share/review | Share acceptance, evidence-backed suggestions and review actions | `user-import/share/routes.ts`, `reviewRoutes.ts` |
| Content source | Shared URL-source identity, extraction attempts, result evidence and user fan-out | `content-source/` |
| Place | Venue identity, resolution, saved-place behavior, photos and presentation | `place/routes.ts` |
| Product page | Assemble catalog/discovered identity, source media and buying actions | `product-page/routes.ts` |
| Shopping/merchant pricing | Country selection, merchant evidence, ranking, redirects and offer refresh | `shopping/`, `merchant-pricing/routes.ts` |
| AI Review | Independent product-research generation and cached review lifecycle | `ai-review/routes.ts` |
| Connected accounts | OAuth connection lifecycle for supported creator accounts | `connected-accounts/routes.ts` |
| Creator library | Synchronize connected-account source media and creator library state | `creator-library/routes.ts` |
| Campaign | Brand campaign behavior and campaign shopping integration | `brand-campaign/routes.ts` |
| Notifications | PostgreSQL-backed notification materialization, inbox and optional push | `notifications/routes.ts` |
| Analytics | Event ingestion, consent-aware aggregation and reporting | `analytics/routes.ts` |
| Create ingest/publish | Source ingestion, explicit product links, draft resolution and publication | `/ingest`, `/ingest/manual`, `/ingest/:ingestId/products`, `/ingest/:ingestId/resolve-unresolved`, `/publish` |

This is a domain map, not an exhaustive endpoint specification. Registration and route-specific authentication are authoritative in [index.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/index.ts). Find's read/action surface is in [routes.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/user-import/find/routes.ts).

## 4. Actual deployed runtime versus available roles

### Current Render pilot

`renderFreeTest.ts` explicitly sets production Node mode but selects the **Render Free test profile**. It imports the API, enables embedded ingestion workers, requires Redis and waits for five registered queue consumers to become ready. It starts PostgreSQL notification processing and analytics maintenance in the same process.

| Behavior | Current profile selected by code | Architectural implication |
|---|---|---|
| Extraction | Shared in-process extraction slot across Create and Find heavy jobs | Protects memory; one long extraction can delay another |
| FFmpeg | Single-thread settings for the Free profile | Lower resource pressure; not a quality or provider change |
| Search | `SEARCH_ENV=development`, `SEARCH_INDEX_BACKEND=postgres_qa` | Pilot uses PostgreSQL QA fallback, not proof of a live OpenSearch cluster |
| Embeddings | `EMBEDDING_PROVIDER=local` | No OpenAI embedding request for this profile |
| Analytics | Maintenance, rollups and admin rollups enabled; interest worker disabled | SQL maintenance shares API resources |
| Notifications | Materializer active; `NOTIFICATIONS_PUSH_ENABLED=false` | In-app processing exists; remote push is intentionally off |
| Shutdown | HTTP stops, maintenance closes, consumers drain with a bounded deadline | Abrupt termination can still require queue recovery |
| Memory | Runtime logs RSS/container samples against a 512 MiB test budget | Instrumentation, not a guarantee against OOM |

Render displayed the service as Free and warned that inactivity can cause request delays of 50 seconds or more. Cold starts and process sleep are deployment properties, distinct from extraction algorithm latency. Code: [renderFreeTest.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/renderFreeTest.ts), [freeTestBudget.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/workers/freeTestBudget.ts).

### Available deployment roles

- `index.ts`: HTTP API with embedded workers controlled by configuration.
- `ingestionWorker.ts`: dedicated ingestion role with schema, admission-file, disk and Redis-persistence readiness checks; starts the five queue consumers.
- `worker.ts`: another aggregate worker entry point. Its startup set differs from `ingestionWorker.ts`; these commands are not interchangeable.
- Notifications and analytics have their own worker modules and can be hosted separately when operationally justified.

The Docker runtime supplies Node, compiled backend code, Python/yt-dlp and FFmpeg. A successful HTTP `/health` response proves liveness only. `/ready/ingestion` and `/ready/search` cover more prerequisites, but only an end-to-end job validates acquisition, providers, persistence and delivery. Code: [ingestionWorker.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/ingestionWorker.ts), [worker.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/worker.ts), [Dockerfile](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/Dockerfile).

## 5. Queues, durable records and recovery

| Queue/processor | Purpose | Failure boundary |
|---|---|---|
| `ingest-pipeline` | Creator source ingestion and draft production | BullMQ default: 3 attempts, exponential 4-second base backoff |
| `content-source-processing` | Find shared-source extraction, resolution, associated source jobs | BullMQ default: 3 attempts, exponential 8-second base backoff; terminal/useful-result rules can prevent unnecessary extraction retries |
| `product-resolve` | Background product-resolution work | Separate consumer; does not itself mean a new extraction source |
| `product-ai-review` | Generate independent product research/review | 3 attempts, exponential 10-second base backoff; evidence/freshness policy also applies |
| `creator-library-sync` | Connected-account/library synchronization | Separate source-library concern, not Find extraction |
| Notification workers | PostgreSQL outbox materialization, maintenance and optional push dispatch/receipts | PostgreSQL claims/recovery; does not use Redis |
| Analytics maintenance | Scheduled SQL work and rollups | PostgreSQL/RPC and feature flags; not one server per calculation |

Queue attempts are not the same as provider retries, HTTP retries or local capture-delivery retries. Those layers may compound the number of calls. Stable job identities, source claims, status checks, attempt IDs, leases and write guards limit duplicate effects; they do not establish universal exactly-once execution. Consumers must tolerate redelivery.

PostgreSQL result persistence and Redis job durability are separate. Redis connectivity alone does not prove persistence or survival of service replacement. This review did not re-audit the live Redis persistence configuration. The dedicated ingestion role's persistence gate is stronger than the Free profile's readiness check. Code: [queue.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/workers/queue.ts), [contentSourceQueue.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/content-source/jobs/contentSourceQueue.ts), [productAiReviewQueue.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/ai-review/jobs/productAiReviewQueue.ts), [startNotificationWorker.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/notifications/jobs/startNotificationWorker.ts).

## 6. Data architecture and ownership

| Record family | What it represents | Ownership/reuse boundary |
|---|---|---|
| User/profile | Account and shopping preferences | User scoped; user-country preference influences offer selection |
| `content_sources` | Canonical source and processing state | Public URL evidence can be reused across importers; private images have owner-scoped identity |
| `user_imports` | A user's relationship to a source and Find lifecycle | User scoped; deleting/removing personal results is not deleting the shared source |
| `content_source_products` | Extracted hypotheses, identity links and evidence | A hypothesis is not automatically a verified catalog product |
| Place records/hypotheses and user place saves | Venue identity, source mention and personal membership | Shared public venue identity, separate source evidence and user saves |
| Catalog products | Canonical product identity and accepted merchant data | Country-independent identity; offer sets may be country-specific |
| Discovered products | Product identity used without automatic catalog promotion in Find | Separate from global catalog publication authority |
| Cart/Stash membership | Personal product save state | Fan-out must respect user removal and scope |
| `ingest_requests`, `ingest_draft_products` | Creator ingestion and reviewable product drafts | Creator workflow; not Find's completion projection |
| `ingest_pipeline_runs`, `ingest_stage_artifacts`, `ingest_frame_assets`, `ingest_extractions` | Creator pipeline runs, stage traces, frame references and results | Operational provenance; not published collection content by themselves |
| `video_extraction_cache` | Versioned extraction evidence | Source/provider/pipeline/context scope; creator and Find namespaces differ |
| Collections and publication records | Creator-edited/published content | Publish-time ownership and eligibility checks |
| Notification and analytics tables | Outbox/inbox/delivery and consent-aware events/rollups | Database processing; separate retention and access policies |

This table identifies record families rather than reproducing every schema column. Migrations define actual constraints, grants, RLS, RPCs and triggers. Find requires the schema contract in [schema.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/user-import/find/schema.ts); result-first completion is implemented by [20261111170000_find_useful_completion.sql](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/supabase/migrations/20261111170000_find_useful_completion.sql). Country offer cache concurrency support is in [20261111150000_shopping_country_offer_cache.sql](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/supabase/migrations/20261111150000_shopping_country_offer_cache.sql). This document does not certify a fresh comparison of all applied migration versions.

## 7. Provider/service catalogue and rationale

| Provider/service | Why Mystash uses it | When it runs / important boundary |
|---|---|---|
| Supabase Auth | Account identity and bearer-token validation | Login/session and authenticated operations; not product reasoning |
| Supabase PostgreSQL | Durable domain data, SQL projections, RLS, RPCs, leases, notification outbox and analytics | Core persistence and transactional work |
| Supabase Storage | Frame/image storage and media variants | Public source frames versus protected private-image lifecycle have different scope |
| Redis + BullMQ | Async work scheduling, retries and consumer coordination | Five logical queues can share one process |
| yt-dlp | Acquire supported public video metadata/downloadable media | Needed when metadata/visual evidence acquisition requires it; platform throttling can block it |
| FFmpeg | Decode video into timestamped JPEG frames | Conditional visual stages; no native whole-video OpenAI request |
| OpenAI vision | Convert pixels into object/product observations | Conditional frames/private images; Find video asks for richer attributes |
| OpenAI scene | Scene/activity context beyond OCR | Conditional media analysis, separate from object observations |
| OpenAI reasoner | Combine normalized source text and media facts into structured hypotheses | Metadata stage and subsequent evidence stages; receives normalized facts, not raw video |
| OpenAI merchant parser | Extract structured merchant fields when deterministic page parsing is insufficient | Merchant-page path; not the product-identity authority by itself |
| Google Cloud Vision OCR | Read visible labels/captions/text from frames | Enabled/configured Google Vision path; can degrade independently |
| Google Cloud Vision logo detection | Additional logo evidence for brand grounding | Separate from inferred object resemblance |
| Serper | Search for product/merchant candidate pages | Default product-intelligence discovery provider; requires configured key |
| Google Custom Search | Alternative search backend | Selected by product-intelligence configuration, not assumed to run alongside Serper |
| Tavily | Extract usable merchant-page content and support enriched PDP discovery | Conditional/cache-aware enrichment, not a mandatory additional call for every fallback action |
| Google Places Text Search | Resolve a named venue to provider identity, address and geography/type evidence | Find place resolution; administrative-only geography is filtered |
| Google place photos | Retrieve supported place imagery through photo service policy | Presentation enrichment; not proof that extraction identified a venue correctly |
| Gemini + Google Search grounding | Research an exact product for the separate AI Review feature | `GeminiAiReviewGenerator`; not the four OpenAI extraction integrations |
| YouTube/Instagram OAuth and platform clients | Connect creator-owned accounts and synchronize supported media/library metadata | Distinct from public-URL yt-dlp extraction |
| Expo push | Optional remote-notification delivery and receipts | Code exists; disabled by current Render test entry point |
| OpenSearch / PostgreSQL QA search | Search index abstraction / pilot database fallback | Current Free profile selects PostgreSQL QA |
| Local / optional OpenAI embeddings | Search embedding abstraction | Current Free profile selects local; optional OpenAI embeddings are not part of active extraction |

Composition and choice sources: [factory.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/product-intelligence/factory.ts), [CompositeMediaUnderstanding.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/media/CompositeMediaUnderstanding.ts), [GeminiAiReviewGenerator.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/ai-review/GeminiAiReviewGenerator.ts), [geminiModel.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/ai-review/domain/geminiModel.ts), [OpenAIEmbeddingProvider.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/search/embeddings/OpenAIEmbeddingProvider.ts).

### Active OpenAI contracts

All four active integrations use **Chat Completions**, not Responses, an agent framework or tool-calling orchestration. They request JSON-object output and perform application parsing/validation. JSON-object mode is not equivalent to a strict JSON Schema guarantee.

| Integration | Model configuration/default | Input | Completion budget |
|---|---|---|---|
| Vision | `OPENAI_VISION_MODEL`, falls back to reasoner model | JPEG image inputs, at most 8 frames per provider call | 2,000 |
| Scene | Same configured vision model | Up to 4 image frames | 800 |
| Reasoner | `OPENAI_REASONER_MODEL`, default `gpt-6-luna` | Source text plus normalized visual/OCR/logo/scene facts | 4,096 |
| Merchant parser | `OPENAI_MERCHANT_MODEL`, default `gpt-6-luna` | Merchant text and textual metadata/image URL candidates | 600 |

For Luna, `activeChatParameters` uses `reasoning_effort: low` and `max_completion_tokens`, omitting temperature. Non-Luna overrides retain the prior temperature/`max_tokens` contract. Merchant image URL strings are not multimodal image inputs. The source default for independent Gemini AI Review is `gemini-3.5-flash-lite`, configurable through `GEMINI_AI_REVIEW_MODEL`; it is not changed by `OPENAI_REASONER_MODEL`.

The OpenAI client/wrapper has SDK and application-level retry/rate-limit behavior. The application wrapper permits up to six attempts for HTTP 429/503 and stores shared cooldown in the historically named `gemini_rate_state` table; that table name does not mean Gemini handles OpenAI extraction. The client does not override the SDK's normal retries/timeouts. Find work scopes add 40-second provider-fetch and 25-second admin-database-fetch deadlines, cancellation and attempt headers on the database transport only. These are scoped fetch deadlines, not an end-to-end extraction deadline. `openai.usage` records integration, requested and returned model, duration, finish reason, input/output/total tokens, and cached/reasoning tokens when returned. Reasoning tokens are included in completion usage, not an additional output total. Failed requests may not return usage. Token logs are not a complete billing ledger, and old mini-model estimates must not be applied to Luna.

Sources: [pipelineConfig.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/config/pipelineConfig.ts), [openaiCompletion.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/pipeline/openaiCompletion.ts), [openaiClient.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/pipeline/openaiClient.ts), [openaiRateLimit.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/pipeline/openaiRateLimit.ts), [OpenAiVisionProvider.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/providers/vision/OpenAiVisionProvider.ts), [OpenAiSceneProvider.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/providers/scene/OpenAiSceneProvider.ts), [OpenAiReasonerProvider.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/providers/reasoner/OpenAiReasonerProvider.ts), [productLinkPreview.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/pipeline/productLinkPreview.ts).

### Configuration and external-call budget

Provider credentials are server-side dependencies, not values embedded in these documents. `OPENAI_API_KEY` authorizes the four active OpenAI integrations; the three role-specific model variables above select their models. `GCP_VISION_ENABLED` and Google service-account configuration control OCR/logo availability. `GOOGLE_PLACES_API_KEY` serves Places/photo integration. `PRODUCT_SEARCH_PROVIDER` selects Serper (`SERPER_API_KEY`) or CSE (`GOOGLE_CSE_API_KEY`, `GOOGLE_CSE_ID`). Tavily and Gemini have separate credentials and budgets. Redis and Supabase configuration are core runtime dependencies; OAuth, search-index and push configuration are independent feature dependencies.

Product Intelligence defaults include a 168-hour search-cache TTL, five trusted PDP enrichment candidates per draft, and up to six additional merchant offers for a user-import product, subject to code clamps and gates. These are ceilings/defaults, not a promise that every extraction performs that many external requests. A cache hit, identity rejection or early gate can eliminate downstream work. Conversely, provider retries can multiply requests. Default Find extraction caps at three products; creator extraction defaults to twelve. The independent AI Review queue can create grounded Gemini research requests after product identification; it is not part of the four-call OpenAI inventory.

See [product-intelligence/config.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/product-intelligence/config.ts), [workContext.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/user-import/workContext.ts) and [createResolvingProcessor.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/content-source/processing/createResolvingProcessor.ts).

## 8. Shared product identity and country-aware commerce

Product detection, exact identification, merchant qualification and offer ranking are distinct decisions:

1. Normalize the evidence-backed hypothesis and score specificity.
2. Look for reusable catalog/discovered identity; preserve exact model/variant requirements.
3. Search and enrich candidate product pages when identity/evidence warrants it.
4. Qualify URLs and merchant page identity; do not treat a search result or category page as a confirmed offer.
5. Select accepted offers for the requesting shopping country.
6. Apply existing merchant-specific affiliate and redirect rules.
7. If identity is unconfirmed, expose a separate deterministic discovery action where evidence is meaningful.

`resolveCountryCode` resolves explicit country, profile country, device locale, configured default, then `IN`. Permissioned registration/location information can populate profile preferences; the backend resolver does **not** silently perform a new geolocation lookup for each extraction. Product Page request handling accepts an explicit query country and reads the verified user's profile/locale. Creator resolution reads the ingestion owner's country; Find resolution obtains an importing user's country. Queue payloads generally carry identifiers, so worker-time profile reads are important: do not describe country as universally snapshotted into every job.

Product identity and reusable source evidence are country-independent. Country offer metadata/cache entries are country-specific. `CountryOfferService` can claim a bounded refresh when suitable local evidence is absent; repeated local misses should not trigger unbounded rediscovery. Suitability uses explicit country-availability evidence, merchant metadata and accepted international options; a `.com` merchant can be local, and a country suffix alone cannot establish availability. Product identity matching precedes offer ranking.

Discovery links remain separate from offers. The current official registry supports Zara search and Apple storefront destinations for IN/US/GB. Unsupported brand/country combinations fall back to Google when a meaningful description exists. No domain invention, regional URL replacement, AI call or paid discovery request is needed just to construct these links. A search action does not assert price, stock, variant or exact identity.

Sources: [country.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/merchant-pricing/country.ts), [requestCountry.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/shopping/requestCountry.ts), [index.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/product-intelligence/index.ts), [ContentSourceResolutionService.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/content-source/processing/ContentSourceResolutionService.ts), [ProductResolver.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/product-intelligence/resolver/ProductResolver.ts), [CountryOfferService.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/shopping/CountryOfferService.ts), [countrySuitability.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/shopping/countrySuitability.ts), [discoveryDestination.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/shopping/discoveryDestination.ts), [AffiliateService.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/shopping/AffiliateService.ts), [productRedirect.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/shopping/productRedirect.ts).

## 9. Security, privacy and trust boundaries

- Treat source descriptions, OCR, webpage text and model output as untrusted evidence. A model response does not authorize a database write, merchant redirect or publication.
- Route authentication, ownership checks, RLS/RPC permissions and repository scoping jointly enforce access. Service-role access makes explicit server-side scope checks essential.
- Public URL-source reuse must not make private original images, personal OCR, user membership or account credentials globally reusable.
- Private image acceptance validates ownership and uploaded content; processing uses private work scope and cleans temporary media. Media retrieval is owner-scoped.
- Provider secrets and OAuth credentials belong in server configuration/encrypted credential storage. No client bundle should contain Supabase service-role, OpenAI, Tavily or merchant-discovery secrets.
- Country routing and fallback links cannot bypass verified URL rules or affiliate attribution. Search links are visibly weaker evidence than confirmed product offers.
- Notification and analytics processing have separate consent, suppression and retention responsibilities; they are not an excuse to reprocess private images.

The documents describe implemented controls and important boundaries; they are not a comprehensive penetration-test certification. Sources: [supabase.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/supabase.ts), [privacy.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/user-import/media/privacy.ts), [service.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/user-import/media/service.ts), [urlValidation.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/shopping/urlValidation.ts).

## 10. Observability, performance and limits

Trace an incident through capture/import ID, content source ID or creator ingest ID, trace ID, processing attempt, branch progress, persistence and synchronization. Do not stop at the first successful model response or `/health`.

The critical path can contain source metadata requests, a reasoner call, conditional video download, frame decoding/upload, parallel vision/OCR/logo/scene work, another reasoner call, merchant search/page enrichment, place resolution and database fan-out. Cache hits and early gates skip work. Optional provider failures can preserve partial facts. Source-platform throttling, missing OCR/logo credentials and merchant page blocking require different diagnoses from model latency.

Existing controls include versioned extraction caches, merchant enrichment/search caches, selective country refresh leases, provider rate-limit coordination, stable queue identities, extraction concurrency limits and per-stage traces. No universal maximum latency or provider-call count follows from this design: retries, optional stages and queue wait vary.

### Material current limitations

- The Free profile is a pilot configuration with cold starts and shared CPU/memory contention; it is not a demonstrated production topology or capacity guarantee.
- A generic high-confidence hypothesis can close the extraction gate even when exact product identity remains unconfirmed. Extraction confidence and merchant verification are deliberately different concepts.
- Find-video visual attributes are richer than the current generic Create/still-image path. Identical-looking inputs need not preserve identical structured attributes across entry points.
- Geography classification combines provider types, extracted semantic kind, contextual equality, ICU country display names and destination/category heuristics. It avoids a maintained city blacklist, but ambiguous names with missing type/context can remain unknown; this is not a universal geographic gazetteer.
- Download/metadata access can fail under YouTube/Instagram restrictions. More model reasoning cannot recover pixels that were never acquired.
- Official deterministic fallback coverage is intentionally small; many brands/countries use Google rather than an invented storefront URL.
- AI Review is independently generated by Gemini and needs identity/evidence validation; extraction success alone does not guarantee review correctness.
- Shared Redis queues can be consumed by any configured compatible worker. Deployment SHA alone does not prove no older local worker is connected; isolate queues or verify consumers during operational validation.
- Live Redis persistence, every feature flag/provider credential and every applied migration were not freshly audited for this documentation task.

## 11. Change and validation guidance

For future extraction changes, test provider adapters separately from orchestration, and test completion from persisted state rather than raw model output. Relevant regression families include place geography/identity/branches; country suitability/cache/affiliate integrity; Find useful completion and private-media ownership; creator manual links, draft resolution and publish eligibility. Use recorded fixtures for deterministic regressions and explicit controlled runs for external provider behavior.

Maintain the three documents together when changing shared provider contracts, country policy, schema projections or runtime composition. Update the baseline only after identifying the deployed commit. These documents were checked against source paths at the pinned revision; no application behavior was modified and no provider calls were made to generate the documentation.
