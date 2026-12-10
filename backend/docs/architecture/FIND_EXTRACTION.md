# Find extraction architecture

**Baseline:** deployed commit `42d0c7df1ce9e067187c10725b76d6e4fd544309`, verified 13 November 2026. See [backend architecture](README.md) for deployment evidence, common providers and security boundaries. This document describes personal Find ingestion, not creator publication.

## 1. Purpose and invariants

Find converts a user's captured source into useful personal product/place results. It can accept supported public source URLs and private images. The goal is durable, usable results, not forcing every source to contain both products and places or promoting every plausible object to the catalog.

The key entities differ:

- **Capture:** a local URL/image delivery operation, possibly pending offline.
- **User import / Find:** one user's relationship to the source and personal result state.
- **Content source:** canonical source identity plus shared processing/evidence for eligible public URLs.
- **Hypothesis:** an extracted product/place claim with evidence and confidence.
- **Resolved identity:** an accepted catalog/discovered product or venue identity.
- **Personal save:** membership in the user's Stash/cart or saved places.
- **Discovery action:** a useful search/storefront action without a confirmed exact product offer.

A source may be shared while each user's membership, shopping country and private media remain separate. Code: [UserImportService.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/user-import/UserImportService.ts), [ContentSourceService.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/content-source/ContentSourceService.ts).

## 2. End-to-end flow

```mermaid
sequenceDiagram
  participant App as Mobile capture
  participant API as Find/import API
  participant DB as PostgreSQL/Storage
  participant Q as BullMQ
  participant P as ContentSourceProcessor
  participant E as Source adapter/extraction
  participant R as Product/place services
  App->>API: Authenticated URL acceptance or completed private upload
  API->>DB: Create/attach user import and source
  API->>Q: Stable source-processing job
  API-->>App: Accepted Find identity
  Q->>P: Claim source and processing attempt
  P->>E: Acquire and extract evidence
  E-->>P: Progressive/final product and place hypotheses
  par Product branch
    P->>R: Resolve product identities/discovery eligibility
    R->>DB: Persist source products and user saves
  and Place branch
    P->>R: Classify/dedupe/resolve venues
    R->>DB: Persist hypotheses, places and user saves
  end
  P->>DB: Finalize branch progress and synchronization
  App->>API: Query Find, results and counts
  API->>DB: Canonical outcome projection
  API-->>App: Processing/completed/attention plus results
```

Useful place evidence can be resolved before the final product stage. The diagram groups the branches for readability; the actual processor coordinates progressive callbacks, claims and final persistence rather than waiting for one monolithic final model response. Sources: [ContentSourceProcessor.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/content-source/processing/ContentSourceProcessor.ts), [createResolvingProcessor.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/content-source/processing/createResolvingProcessor.ts).

## 3. Capture, acceptance and identity

The mobile app's local delivery lifecycle handles connectivity and native shares. Those delivery retries are distinct from backend extraction retries. The visible Find screen no longer renders the old persistent pending URL/image sections above Activity; removing those cards did not remove background capture delivery.

Public URL imports normalize source identity and attach a user import to a canonical content source. Existing processing/result state can be reused rather than creating independent extraction work for every user. Stable queue IDs and database claims handle concurrent acceptance; source reuse is not permission to reuse another user's private image.

Private images use `/finds/media/uploads` initialization, upload status, `/complete`, and owner-scoped media retrieval. Uploaded bytes must satisfy the server's accepted media contract; a client assertion that upload succeeded is insufficient. The source/media privacy layer controls acceptance, scope, variants, cancellation and cleanup.

Read/action APIs include `/imports`, import retry, `/finds`, `/finds/counts`, `/finds/batch`, Find detail, source results and result restore/review operations. These contracts present a user-scoped projection over source evidence. Sources: [routes.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/user-import/routes.ts), [routes.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/user-import/find/routes.ts), [routes.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/user-import/media/routes.ts), [service.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/user-import/media/service.ts).

## 4. Worker orchestration and state ownership

`ContentSourceProcessor` is the Find orchestration boundary. Its factory wires media adapters, product resolution, venue resolution, progress and user-country access. It claims a source, maintains an attempt identity, receives evidence, persists result rows, runs product/place branches and synchronizes personal membership.

Source processing status is not the entire user-visible outcome. The processor records branch progress, while the Find SQL projection combines progress with actual persisted results and Stash synchronization. It can resume a failed downstream branch from already-persisted compatible evidence instead of downloading/reasoning again.

A re-share/manual retry may retire a terminal BullMQ job so the stable ID can be reused. Active work is not blindly removed. Source attempts and import write guards prevent stale work from freely writing after cancellation/removal. The queue's default is three attempts with exponential backoff starting at eight seconds; terminal errors and useful-result finalization constrain what should actually retry. Sources: [contentSourceQueue.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/content-source/jobs/contentSourceQueue.ts), [ContentSourceProcessor.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/content-source/processing/ContentSourceProcessor.ts).

## 5. Public video extraction: evidence before identity

The video adapter invokes `progressiveExtract.ts` using the Find/user-import cache scope. It does **not** call the creator draft orchestrator. The source cache includes platform/external source identity, pipeline/provider versions, context version and the Find-specific evidence namespace (`places-v4-find-evidence` at this baseline).

### Stage 1 — source text

Acquire available title, description/caption, creator metadata and transcript/caption context through supported YouTube/Instagram acquisition paths. Instagram caption text is not equivalent to a full spoken transcript; no universal ASR service is implied. Normalize the context, run the reasoner, validate and rank hypotheses.

The reasoner receives text and normalized evidence. At this stage it has not necessarily seen any video pixels. A sufficient product gate can finish without downloading the video. Strong, text-grounded place names with locality can be published as early venue evidence independently.

### Stage 2 — visual enrichment when the product gate remains open

Download supported video through yt-dlp, decode timestamped frames with FFmpeg, store frame references and run composite media understanding. Default frame planning uses 3 frames for clips under 10 seconds, 3 for 10–30 seconds, 5 for 30–90 seconds and 8 for 90 seconds–5 minutes. These are configuration defaults, not a guarantee that every clip yields that many usable frames.

The composite runs four evidence channels in parallel:

| Channel | Evidence supplied | Why it is separate |
|---|---|---|
| OpenAI object vision | Visible product/object observations and, for Find video, richer attributes such as category, color, material/pattern, observed brand text and visible details | Captures pixels beyond text; observed appearance is weaker than exact identity |
| Google OCR | Text visible in frames | Can ground labels/model names that object resemblance cannot |
| Google logo | Logo detections and confidence | Independent brand evidence |
| OpenAI scene | Scene label and activities | Helps interpret usage/context without claiming an exact product |

Provider failures yield empty slices for the failed channel rather than discarding all successful channel output. The normalized aggregate is passed to the reasoner; the reasoner does not receive a native video stream. Vision/scene providers receive images, while the reasoner receives the resulting structured/textual facts.

### Stage 3 — incremental additional frames

If the gate still needs evidence and a local video exists, plan additional frames within the configured enrichment budget (default target `STAGE3_MAX_FRAMES=10`). Analyze new frames, merge facts and reason again. Already-analyzed evidence is reused. This is bounded progressive enrichment, not an autonomous agent searching until it finds something.

Default product gate: at least one candidate and maximum confidence at least `0.6`. Find excludes some merely possible, text-only hypotheses from the early gate; it does not eliminate every possible generic-category early exit. Places alone do not close the product evidence budget, and missing places do not introduce an extra model stage after the product gate has closed.

Sources: [videoAdapter.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/content-source/processing/videoAdapter.ts), [progressiveExtract.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/stages/progressiveExtract.ts), [gate.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/stages/gate.ts), [pipelineConfig.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/config/pipelineConfig.ts), [youtubeContext.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/pipeline/youtubeContext.ts), [instagramContext.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/pipeline/instagramContext.ts), [CompositeMediaUnderstanding.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/media/CompositeMediaUnderstanding.ts), [OpenAiVisionProvider.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/providers/vision/OpenAiVisionProvider.ts).

## 6. Private still-image path

The image adapter verifies accepted owner-scoped image evidence, creates processing-compatible temporary image data and invokes media understanding. There is one image, not a video timeline, transcript or frame-escalation sequence. The reasoner uses the private still-image instruction variant: extract public purchasable identity or named public venues; do not repeat private text or invent a model from visual resemblance.

The current still-image vision path uses the generic vision configuration, whereas Find video enables the richer Find-specific observations. Validation also differs: the still-image path does not preserve all the structured attributes retained by Find video. This is a current implementation difference, not a claim that a still image carries only OCR.

Identity claims require grounded source evidence; resemblance alone is not enough to manufacture merchant URLs, prices or exact models. The adapter verifies that claimed OCR identity words actually appear in OCR output, limits retained evidence sources, and clears inferred merchant URL/price/currency fields. If vision fails and no OCR text exists, the adapter reports unavailable understanding rather than treating an empty slice as successful recognition. Private work scopes constrain logging, caches, fetch/database operations and writes. Temporary media is cleaned up. Private image facts are not inserted into a globally reusable public-source extraction cache.

Sources: [imageAdapter.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/content-source/processing/imageAdapter.ts), [privacy.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/user-import/media/privacy.ts), [imageCodec.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/user-import/media/imageCodec.ts), [OpenAiReasonerProvider.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/providers/reasoner/OpenAiReasonerProvider.ts), [ProductValidator.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/products/ProductValidator.ts).

## 7. Webpage path

Webpage sources use the processor's webpage adapter and merchant-preview/enrichment facilities rather than FFmpeg and video frames. Canonical page evidence, deterministic parsing, extraction fallback and cache behavior determine the result. Do not assume every accepted source executes vision, Google OCR, Serper and Tavily: source kind and existing evidence decide which services run.

The merchant parser can use OpenAI for structured page metadata when simpler parsing is insufficient. URLs or image URLs contained in merchant text are not proof of product identity and are not automatically multimodal inputs. Code: [createResolvingProcessor.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/content-source/processing/createResolvingProcessor.ts), [productLinkPreview.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/pipeline/productLinkPreview.ts).

## 8. Product identification and shopping actions

The product branch validates hypotheses and invokes the shared Product Intelligence resolver using the **non-promoting Find policy**. It may reuse catalog identity or create/use discovered identity as permitted; it does not automatically publish unverified extraction guesses into the global catalog.

Identity guards consider specificity, brand/model/category evidence, merchant page type and exact/variant consistency. Source labels such as OCR, metadata, transcript and logo carry different trust from an inferred visual possibility. A `.62` hypothesis is not a 62% guarantee that a candidate merchant page is the same product.

Resolution and offer ranking are separate. The importing user's shopping country affects offer selection and selective local discovery. Shared extraction and reusable product identity are not country-specific copies. The Product Page resolves the requesting country again, so changing preference can change the buying order without requiring a new source extraction.

### Fallback action hierarchy

1. Confirmed identity uses existing product and buying actions.
2. Grounded registered brand plus meaningful product description can generate an official storefront search.
3. Registered storefront without supported search can generate a visit-store action.
4. Otherwise a meaningful description can generate Google search.
5. Insufficient evidence produces no useless action.

At this revision, the deterministic registry covers Zara search and Apple storefronts for IN/US/GB. Brand grounding checks persisted observed/source-text attributes, not a model's unsupported brand guess. Other brands/countries fall back to Google. Links are separate discovery destinations, never offers and never assertions of stock, price or exact match. Generation makes no additional model or paid discovery request.

Sources: [ContentSourceResolutionService.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/content-source/processing/ContentSourceResolutionService.ts), [ProductResolver.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/product-intelligence/resolver/ProductResolver.ts), [discoveryDestination.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/shopping/discoveryDestination.ts), [CountryOfferService.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/shopping/CountryOfferService.ts).

## 9. Place classification, resolution and deduplication

Place extraction separates **administrative geography** from visitable destinations. A city, state or country may remain contextual address/locality evidence without becoming its own card. Classification uses semantic/type evidence and provider geography types; it is not a hardcoded city/country blacklist. It must preserve valid named landmarks, attractions, parks, beaches and natural destinations.

A venue mention passes specificity/search eligibility checks, then Google Places Text Search can establish a provider ID, display name, address/location and type evidence. A named public destination can remain an unverified lead when evidence is useful but provider verification is incomplete. “Unverified” refers to identity/provider confirmation, not necessarily failure to detect the name.

Deduplication compares normalized identities, aliases, provider IDs, locality/address and branch evidence. Similar names alone do not justify merging branches. Alias/name matches with conflicting branch/address evidence stay separate; uncertain grouping remains conservative. Provider result reuse and progressive-resolution memoization avoid repeating the same place lookup unnecessarily.

Validation appears at mention parsing/classification, resolution/persistence and presentation. A presentation filter can suppress old geography-only rows without broad historical reprocessing or deleting unrelated data. A venue's geography remains useful context even if a standalone administrative card is rejected.

Sources: [placeClassification.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/place/placeClassification.ts), [decidePlaceMention.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/place/decidePlaceMention.ts), [placeMentionDedupe.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/place/placeMentionDedupe.ts), [placeIdentityMatch.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/place/placeIdentityMatch.ts), [PlaceResolver.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/place/PlaceResolver.ts), [GooglePlacesTextSearchProvider.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/place/GooglePlacesTextSearchProvider.ts), [persistUnresolvedPlaceLeads.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/place/persistUnresolvedPlaceLeads.ts), [placePresentationGroups.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/place/placePresentationGroups.ts).

## 10. Persistence, personal delivery and canonical completion

The processor persists source hypotheses and accepted identities, then fans out eligible product/place membership to relevant user imports. Membership and synchronization state matter: identifying something in memory is not the same as saving it successfully. Source sharing must not recreate a personal item the user deliberately removed.

The canonical SQL outcome projection drives Find detail/list/count semantics and related consumers. Its state considers product/place branch status, persisted result membership, attempt alignment, incomplete metadata and Stash synchronization.

| User-visible category | Actual interpretation at this revision |
|---|---|
| Processing | Extraction or synchronization is active/pending; a running job can be marked delayed after 10 minutes |
| Completed — found | At least one persisted useful product/place result or eligible discovery product exists, and required synchronization has completed |
| Completed — partial | Useful persisted results exist with an optional failed branch; details can retain warnings/manual retry |
| Completed — nothing found | Processing completed without eligible results and without a relevant failure |
| Needs attention | Incomplete/unusable processing state, relevant failure with no useful result, failed synchronization/persistence or required intervention |

A useful saved place can complete a Find even if no product was identified. A useful persisted discovery lead can also count at this deployed revision; its count is distinct from confirmed products. A running job is not reclassified as attention solely because it is slow. UI wording must not present discovery leads as confirmed buying offers.

Sources: [20261111170000_find_useful_completion.sql](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/supabase/migrations/20261111170000_find_useful_completion.sql), [schema.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/user-import/find/schema.ts), [ContentSourceProcessor.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/content-source/processing/ContentSourceProcessor.ts).

## 11. Retry semantics

There are four separate retry layers:

1. **Local delivery:** send an accepted capture when connectivity/auth permits.
2. **Queue execution:** retry a failed source job according to BullMQ and terminal-error policy.
3. **Provider/network:** retry selected transient failures inside acquisition/model/search adapters.
4. **Personal delivery/repair:** complete result synchronization without necessarily extracting the source again.

Successful empty extraction is terminal success and should not automatically repeat just because nothing was found. Useful durable results suppress automatic rerunning for optional branch failures; warnings/manual retry remain possible. Relevant failures with no usable persisted result retain retry/attention behavior. Compatible persisted evidence allows a failed branch to resume. A manual retry/re-share is a distinct user action, subject to ownership, source and job-state checks.

Avoid diagnosing a long run solely from the UI spinner. Inspect queue wait, source acquisition, stage gate, provider retries, branch finish, persistence and synchronization separately. Code: [ContentSourceProcessor.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/content-source/processing/ContentSourceProcessor.ts), [contentSourceQueue.ts](https://github.com/rishabh2317/mystash-app/blob/42d0c7df1ce9e067187c10725b76d6e4fd544309/backend/src/content-source/jobs/contentSourceQueue.ts).

## 12. Presentation contract

Find Activity and All Finds consume canonical outcomes rather than inventing independent completion rules. Product/place results can have separate verification and warning labels. Product Page Featured tiles retain their styling: a Find-origin source opens the shared source-video player, while actual related collection reels use normal collection/feed playback. This is a media-navigation distinction, not a change to extraction provenance.

## 13. Operational checkpoints and limitations

For one test ingestion, capture source/import ID and inspect: acceptance → queue identity → claim/attempt → metadata availability → gate → downloaded frames if needed → provider metadata → hypotheses → identity qualification → persisted rows → personal saves → canonical outcome. Compare returned model names and usage, not only requested configuration.

Important current limits are generic early product gates, non-uniform rich-attribute preservation between video/images, source-platform blocking, missing OCR/logo credentials, conservative identity rejection and small official fallback coverage. The pipeline cannot confidently identify an exact shoe/dress model from resemblance alone. More frames help only if acquired, selected and analyzed; more search helps only when the query has sufficient identity evidence.

Regression areas: administrative geography versus named destinations; address spelling and branches; private media ownership; source reuse across countries; country changes and cached local-offer misses; affiliate URLs; useful-place-only completion; empty success; branch/persistence failure; no paid calls for deterministic fallback. Existing tests are evidence of intended contracts, not a claim that an external provider will always return the same answer.
