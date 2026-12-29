# Find execution and dependency map

[Release findings](find-parity-audit.md) · [Evidence](find-audit-evidence.md) · [Index](find-audit-index.md)

This is the production path traced at `57add3a`. Backend names below start under `backend/src` unless otherwise indicated. The table compares the pushed tree and the refined tree. “Shared” means both policies in the same refined executable can see the behavior. The offline tests substitute providers, users or storage in several places.

```mermaid
flowchart TD
  A[Paste or share or private capture] --> B[Owned outbox and acceptance]
  B --> C[Import and content source]
  C --> D{Existing usable result}
  D -->|yes| M[Owner projections and Stash sync]
  D -->|no| E[Queue and fenced source attempt]
  E --> F{Media kind}
  F -->|web| G[Canonical URL and merchant extraction]
  F -->|private image| H[Owner media and still analysis]
  F -->|video| I[Source cohort and scoped extraction cache]
  I --> J[Title, post copy and available subtitles]
  J -->|unsettled or eligible recovery| K[Public YouTube clip or local media]
  K --> L[Speech, frame evidence and reconciliation]
  G --> P[Candidate rows]
  H --> P
  J --> P
  L --> P
  P --> Q[Product identity, offers and discovery]
  P --> R[Place hypotheses and branch resolution]
  Q --> M
  R --> M
  M --> S[Activity, detail, retry, remove, restore and delivery]
```

## Feature parity by execution boundary

| Boundary | Pushed baseline | Refined behavior and relevant evidence |
|---|---|---|
| Mobile entry | Paste, native share, gallery and camera. Outbox delivery, acknowledgement, account switching and retry. | Source unchanged. `src/hooks/useFindCapture.ts`, `src/hooks/useFindImageCapture.ts`, `src/services/captureDelivery.ts`, `captureTransport.ts`, `modules/mystash-share`. Offline adapters cannot certify OS entry or camera permission behavior. |
| HTTP entry | Authenticated import acceptance and optional intent, existing import list, private media, Find reads and actions. | Same handlers registered by `index.ts:163–169`. `user-import/share/service.ts` validates, applies capacity admission and invokes durable acceptance. `user-import/share/contracts.ts` and `routes.ts` handle client capture, digest and revision. The shared schema gate changed. |
| Source and owner | Shared public source versus owner-specific imports, membership, private image handling and hidden-state exclusion. | `user-import/share/branchScope.ts` unions interests of visible owners. Combined work can include both branches even when one owner wants only products. `user-import/find/queryService.ts:232–268` filters the detail per intent. A change in one owner's outcome must never change another owner's saves. |
| Work and recovery | BullMQ source queue, worker, stable IDs, persisted acceptance recovery, live ownership assertions, delayed retries and terminal handling. | `content-source/jobs/{jobIdentity,contentSourceQueue,contentSourceWorker,terminalJob,offerRecovery}.ts`, `user-import/share/recovery.ts`. Queue name `content-source-processing`, processing attempts 3, worker concurrency 2 per instance. Other job types have different policies. Worker replay uses a private socket. No real fleet saturation test. |
| Claim and progress | Claim, heartbeat, lease fencing, branch statuses, reuse and resume. | `user-import/ImportProgressRepository.ts:44–88` adds attempt-linked video report, fenced scope update and one short renewal retry for selected database errors. A false ownership result stops. Current processing version must match for resume. `ContentSourceProcessor.ts:172–195,274–354` avoids a duplicate scope write and retains successful branches. |
| Distribution | One video policy in the pushed application. | `stages/findVideoPolicy.ts:11–19` hashes content-source ID for both mode. No client choice, no automatic twin run. Private image and web paths bypass assignment. `ContentSourceProcessor.ts:96–110` may reuse prior work. A READY record can predate new policy. |
| Cache and claims | Shared extraction result with scoped reads and versioned processing. | `stages/progressiveExtract.ts:230–270,707–721` tries the base scope then branch cache on miss. New suffix `-video-v2-refined-2`. Accepts a complete compatible v2 report, excludes final Gemini stage from this cache. A durable Gemini dispatch receipt is separate. Version changes are no proof that existing ready imports have been recomputed. |
| YouTube | Platform availability guard, title, creator, description, thumbnail, transcript and cues, direct Gemini fallback and local acquisition. | `stages/progressiveExtract.ts:293–313,490–529`, `providers/video/{youtubeProbe,youtubeCooldown,YtDlpVideoProvider,geminiFindVideo}.ts`. V2 probes identity, availability, age and live state before eligible direct analysis. Measured duration can raise the clip to 180 seconds. Failure, insufficient evidence or longer footage may need a local download. Direct support is specific to YouTube. |
| Instagram | oEmbed and yt-dlp context, restrictions and local video processing. | `pipeline/instagramContext.ts:98–208`, `stages/progressiveExtract.ts:314–342`. Post text stays metadata on Find. Missing text alone need not prevent extraction. Missing access can stop it. No Instagram URL is sent through the YouTube clip path. |
| Captions and scope | Text extraction and multimodal recovery already existed. | `stages/findEvidence.ts:118–142` uses text-grounded identifiers and brand/model evidence. `stages/findRouting.ts:19–30,69–157,225,302–334` infers list size, venue pins, city, topic, ranking hints and text sufficiency. The title and description fix the topic early. Speech can affect later text sufficiency but does not recompute that topic. Hashtags, a repeated city and an on-screen title do not necessarily provide independent evidence. |
| AI reasoning | Existing OpenAI reasoner, visual analysis, OCR, logo and scene extraction. | `providers/reasoner/OpenAiReasonerProvider.ts:24–51` adds v2 instructions. `providers/video/geminiRequest.ts` changes the shared structured prompt and required fields. `geminiFindVideo.ts:27–175` checks words, labels, markings and associations. No independent agent loop. Several text windows, local visual passes and merchant resolution can still generate multiple calls. |
| Speech | Existing timed captions and visual recovery. | `media/findSpeech.ts` assesses cue gaps and duration before local Whisper. ffprobe checks audio, ffmpeg prepares it, whisper.cpp produces timed text. Limit 1,800,000 ms. Unavailable, silent, partial and transcribed are distinct. `findVideoPolicy.ts:62–118` bounds text windows and later frame context. Missing binary/model, partial media or a denied budget can leave gaps. |
| Frames | Adaptive sampling, stage-three sampling, visual model, Cloud Vision OCR/logo and scene analysis. | `media/FrameExtractor.ts` reports requested frame count and duration uncertainty. `media/CompositeMediaUnderstanding.ts` consumes per-extraction OCR/logo slots across passes. `progressiveExtract.ts:466–475,553–685` narrows the scene and Cloud Vision workload. Sampled coverage does not prove every object was seen. |
| Still image | Private upload reservation, signed staging, normalized original and thumbnail, authenticated variant reads, cleanup, identity isolation. | No direct media service change. `user-import/media/{service,imageCodec,privacy,publicIdentity}.ts`, `content-source/processing/{imageAdapter,imageIdentityEvidence}.ts`, `components/find/PrivateFindImage.tsx`. Private capture pixels must not enter public merchant evidence. A separate public illustration may accompany an owner-authorized finding. |
| Web product | Canonicalize supported URLs, enrich merchant page, apply retry and evidence checks. | `content-source/processing/webAdapter.ts`, `pipeline/productLinkPreview.ts:379,856–875`. No new link extractor. Shared candidate mapper accepts finite nonnegative numeric prices including zero. Blocked, empty or misleading merchant pages still limit coverage. |
| Product evidence | Preserve grounded hypotheses, model and style evidence, avoid unsupported exact attachments, discovery descriptions and URL actions. | `stages/findEvidence.ts:175–246`, `findRouting.ts:161–300`, `content-source/processing/{mapCandidates,progressiveRows,userAttachPolicy}.ts`. V2 adds descriptive object leads, filters badges and category echoes, keeps supported variants, caps input at 32. Uncertain observations can remain searchable without an offer. See lost-lead counterexample. |
| Merchant resolution | Local catalog, discovered identity, search cache, merchant enrichment, variant and model checks, offers and retries. | `product-intelligence/resolver/ProductResolver.ts`, `search/{ProductSearchQueryBuilder,SerperSearchProvider,TavilyEnrichedPdpSearchStrategy,productReference}.ts`, `verification/merchantEvidence.ts`. The strategy's class name alone does not identify the active search vendor. Replays recorded Serper. Manufacturer reference support expanded. Reference URLs and display thumbnails do not establish purchasable identity. |
| Product limits | Per-product and shared request budgets. | `product-intelligence/budget.ts:6–66` allows up to three searches and three page reads per product over 45 seconds and six of each over 90 seconds per active budget. The new pending set reserves opportunities, and a successful first read may release spare capacity. These are logical budgets, not end-to-end deadlines. Cache, separate retries and late-arriving hypotheses must be measured separately. |
| Binding and saving | Non-promoting consumer resolution, canonical or discovered binding, distinct search leads, Stash sync. | `ContentSourceResolutionService.ts:175–345` validates visual offers, merchant URLs and identity. `discovered/DiscoveredProductService.ts` backfills missing photos. `product-observation/merchantActions.ts` and `content-source/jobs/offerRecovery.ts` keep offer retries distinct from a new extraction. `user-import/find/stashSync.ts` and `userImportBagSync.ts` cover membership. No evidence of consumer promotion into Creator inventory. |
| Product display | Stored image, model references, approved similar imagery, authorized private preview, art and search fallback. | `product-observation/{modelPhoto,representativeImage,productPhoto}.ts`, `user-import/share/assessment.ts`, `user-import/find/queryService.ts:180–205`. New bounded reads for missing bound images and normalized aliases. Exact keys must come from authorized rows. Similar thumbnails require approved hosts and public URL checks. `components/find/FindDetailView.tsx:88–151` distinguishes search and save actions. A stored image can fail to load. |
| Place resolution | Identify supported names, resolve or preserve leads, save to Stash, reuse resolved hypotheses and address matches. | `place/PlaceResolver.ts:88–161` checks existing evidence and a request-local cache. V2 can reuse one matching Google record with distinct city and locality and an unsaturated candidate pool. Pins and OCR sign candidates affect eligibility and matching. `place/{placeMaySearch,placeIdentityMatch,decidePlaceMention,persistUnresolvedPlaceLeads}.ts` remain separate from photo matching. |
| Activity and history | Counts, cursor pagination, batch and source reads, owned detail, saved items, suggestions, hide, retry, remove, restore, notification deep links. | `user-import/find/{routes,queryService,outcome,membershipQuery,presentation}.ts`, `src/state/find*Controller.ts`, `components/find`, `app/stash/saved-finds.tsx`, `app/notifications/find/[findId].tsx`. No client source changes. A display-only reference cannot create identity. Integration gap described in the evidence file. |
| Terminal delivery | Existing import outcomes, notifications and analytics after reconciliation. | `user-import/find/terminalDelivery.ts`, `src/analytics/findMeasurement.ts` and Find notification SQL. SQL checks include duplicate delivery, preferences, consent and hidden imports. Actual push delivery and app resume were not exercised. |

## Provider and media boundaries

| Dependency | What it supplies | Fallback or constraint |
|---|---|---|
| Supabase PostgreSQL and Storage | Identity, progress, offers, saves, media authorization, durable receipts and wallet | Owner controls and service-role functions must survive failure and retry. No raw key values belong in audit logs. |
| Redis and BullMQ | Work dispatch, delayed execution and consumer discovery | Database progress and job identity are different guarantees. A connected worker does not prove a job completed. |
| YouTube, Instagram and yt-dlp | Public metadata and accessible media | Platform restrictions, rate limits and download availability apply. A public thumbnail alone cannot prove that the video was analyzed. |
| Gemini direct or optional regional function | Timed YouTube observations, visible text and spoken hints | `supabase/functions/find-youtube-visual/index.ts:40` forwards bounded seconds. No independent proof that the regional function was deployed. A clip receipt only covers the portion requested. |
| OpenAI and Google Cloud Vision | Text reasoning, scene/objects and OCR/logo respectively | Separate calls, failures and admission controls. Cloud Vision does not establish a merchant or a venue branch. |
| Merchant pages and search | Identity, variant, imagery, price and listing actions | HTML, cached metadata and provider results can disagree. No authentication bypass. Require matching evidence for actions. |
| Google Places | External place candidates, location and branch data, explicit paid photo route | `content-source/processing/createResolvingProcessor.ts:93–97`, `place/GooglePlacesTextSearchProvider.ts:136`. No live Overture or alternate text-search provider in this wiring. |
| Wikipedia and Wikimedia Commons | Nearby article image then licensed file, author, attribution and image URL | `place/photos/CommonsVenuePhoto.ts:12–29,77–95` searches within 300 m, checks names, distance and filenames, rejects unsuitable metadata. No encyclopedia summaries or general place database ingestion. |
| Open datasets and Icecat | Offline evaluation only | The earlier report contains Bengaluru Overture candidate counts, WDC observations and failed anonymous Icecat requests. No authenticated Icecat benchmark or new token access in this audit. No inferred image licence from a match. |

### Venue photo sequence

The worker may prewarm photos through `place/photos/venueWarmup.ts`. The authorized read checks the provider and rate limits. The stored resolver can reuse media, otherwise discovery tries an approved official resource for the correct provider ID and then Commons. In this implementation disabling the Commons integration also short-circuits this public resolver. A lead photo lookup is display-only. `components/place/PlaceImage.tsx:48–74` requests the normal path first. Where enabled, **View venue photo** submits a separate Google request. `src/services/placeImageClient.ts:89–157` partitions requests by owner, uses in-session reuse for eligible media, handles failures and retries a broken thumbnail with the original. This is separate from public Stash.

### Cost and runtime controls

`finops/meter.ts` admits operations and records attempts, units and resource counters. `tokens/runtime.ts` checks rollout prerequisites. `tokens/childWork.ts` fences child work. `providers/video/directVideoUsage.ts:20–40` separates cached input from the remainder and preserves modality counters. Do not add counters to units. Incomplete receipts are not evidence of zero charge.

The additive migration `20261228120000_find_video_coverage.sql` adds a JSON report and a service-only remaining-budget function. It considers linked operations and token state, excludes presentation and separately accounted work and fails closed on incomplete receipts. The comparison path uses a background allowance. The video dispatcher has ten slots and reserves the last one from text. Default estimates in microdollars are 1,000 for text, 5,500 for clip, 7,500 for visual and 3,000 for deep work. These are admission estimates. Merchant, Places, storage, background work and presentation costs require separate reconciliation.

The runtime image builds speech only with `FIND_BUILD_SPEECH=true`. The launch environment must point to the model and executable. The scratch worker check does not build this Docker image. See [version operations](video-v2.md) for worker settings and rollback. Restoring a policy is different from restoring an executable.
