# Find audit index

[Findings](find-parity-audit.md) · [Map](find-audit-map.md) · [Evidence](find-audit-evidence.md)

## Application diff

All 61 paths between the two pinned application commits. Counts are added and removed lines. A shared file can have callers outside Find. The links target the refined tree.

| File | Added | Removed |
|---|---:|---:|
| [backend/Dockerfile](../../../backend/Dockerfile) | 17 | 1 |
| [backend/docs/find/refined-p0-results.md](../../../backend/docs/find/refined-p0-results.md) | 37 | 0 |
| [backend/docs/find/video-v2.md](../../../backend/docs/find/video-v2.md) | 36 | 0 |
| [backend/package.json](../../../backend/package.json) | 4 | 0 |
| [backend/scripts/checkFindReady.ts](../../../backend/scripts/checkFindReady.ts) | 48 | 0 |
| [backend/scripts/compareFindVideo.ts](../../../backend/scripts/compareFindVideo.ts) | 140 | 0 |
| [backend/scripts/findOpenDataBenchmark.py](../../../backend/scripts/findOpenDataBenchmark.py) | 55 | 0 |
| [backend/scripts/findWorkerReplay.sh](../../../backend/scripts/findWorkerReplay.sh) | 14 | 0 |
| [backend/scripts/tokenWalletChecks.py](../../../backend/scripts/tokenWalletChecks.py) | 9 | 0 |
| [backend/src/content-source/domain/types.ts](../../../backend/src/content-source/domain/types.ts) | 1 | 0 |
| [backend/src/content-source/processing/ContentSourceProcessor.ts](../../../backend/src/content-source/processing/ContentSourceProcessor.ts) | 38 | 7 |
| [backend/src/content-source/processing/ContentSourceResolutionService.ts](../../../backend/src/content-source/processing/ContentSourceResolutionService.ts) | 6 | 1 |
| [backend/src/content-source/processing/createResolvingProcessor.ts](../../../backend/src/content-source/processing/createResolvingProcessor.ts) | 4 | 3 |
| [backend/src/content-source/processing/findVideoReplay.test.ts](../../../backend/src/content-source/processing/findVideoReplay.test.ts) | 173 | 0 |
| [backend/src/content-source/processing/mapCandidates.ts](../../../backend/src/content-source/processing/mapCandidates.ts) | 12 | 10 |
| [backend/src/content-source/processing/videoAdapter.ts](../../../backend/src/content-source/processing/videoAdapter.ts) | 2 | 1 |
| [backend/src/domain/types.ts](../../../backend/src/domain/types.ts) | 2 | 1 |
| [backend/src/media/CompositeMediaUnderstanding.ts](../../../backend/src/media/CompositeMediaUnderstanding.ts) | 20 | 9 |
| [backend/src/media/FrameExtractor.ts](../../../backend/src/media/FrameExtractor.ts) | 8 | 7 |
| [backend/src/media/findSpeech.ts](../../../backend/src/media/findSpeech.ts) | 146 | 0 |
| [backend/src/place/PlaceRepository.ts](../../../backend/src/place/PlaceRepository.ts) | 1 | 0 |
| [backend/src/place/PlaceResolver.ts](../../../backend/src/place/PlaceResolver.ts) | 18 | 2 |
| [backend/src/place/SupabasePlaceRepository.ts](../../../backend/src/place/SupabasePlaceRepository.ts) | 1 | 1 |
| [backend/src/place/decidePlaceMention.ts](../../../backend/src/place/decidePlaceMention.ts) | 2 | 2 |
| [backend/src/place/persistUnresolvedPlaceLeads.ts](../../../backend/src/place/persistUnresolvedPlaceLeads.ts) | 2 | 2 |
| [backend/src/place/placeIdentityMatch.ts](../../../backend/src/place/placeIdentityMatch.ts) | 3 | 1 |
| [backend/src/place/placeMaySearch.ts](../../../backend/src/place/placeMaySearch.ts) | 12 | 3 |
| [backend/src/product-intelligence/budget.ts](../../../backend/src/product-intelligence/budget.ts) | 28 | 2 |
| [backend/src/product-intelligence/domain/types.ts](../../../backend/src/product-intelligence/domain/types.ts) | 3 | 0 |
| [backend/src/product-intelligence/resolver/ProductResolver.ts](../../../backend/src/product-intelligence/resolver/ProductResolver.ts) | 2 | 1 |
| [backend/src/product-intelligence/search/ProductSearchQueryBuilder.ts](../../../backend/src/product-intelligence/search/ProductSearchQueryBuilder.ts) | 4 | 0 |
| [backend/src/product-intelligence/search/SerperSearchProvider.ts](../../../backend/src/product-intelligence/search/SerperSearchProvider.ts) | 5 | 1 |
| [backend/src/product-intelligence/search/TavilyEnrichedPdpSearchStrategy.ts](../../../backend/src/product-intelligence/search/TavilyEnrichedPdpSearchStrategy.ts) | 15 | 4 |
| [backend/src/product-intelligence/search/productIdentityCompatibility.ts](../../../backend/src/product-intelligence/search/productIdentityCompatibility.ts) | 1 | 1 |
| [backend/src/product-intelligence/search/productReference.ts](../../../backend/src/product-intelligence/search/productReference.ts) | 1 | 1 |
| [backend/src/product-observation/modelPhoto.ts](../../../backend/src/product-observation/modelPhoto.ts) | 44 | 5 |
| [backend/src/product-observation/productPhoto.test.ts](../../../backend/src/product-observation/productPhoto.test.ts) | 38 | 1 |
| [backend/src/product-observation/representativeImage.ts](../../../backend/src/product-observation/representativeImage.ts) | 24 | 1 |
| [backend/src/providers/reasoner/OpenAiReasonerProvider.ts](../../../backend/src/providers/reasoner/OpenAiReasonerProvider.ts) | 2 | 1 |
| [backend/src/providers/reasoner/ReasonerProvider.ts](../../../backend/src/providers/reasoner/ReasonerProvider.ts) | 1 | 0 |
| [backend/src/providers/video/YtDlpVideoProvider.ts](../../../backend/src/providers/video/YtDlpVideoProvider.ts) | 2 | 1 |
| [backend/src/providers/video/directVideoUsage.ts](../../../backend/src/providers/video/directVideoUsage.ts) | 18 | 2 |
| [backend/src/providers/video/geminiFindVideo.test.ts](../../../backend/src/providers/video/geminiFindVideo.test.ts) | 19 | 0 |
| [backend/src/providers/video/geminiFindVideo.ts](../../../backend/src/providers/video/geminiFindVideo.ts) | 25 | 16 |
| [backend/src/providers/video/geminiRequest.ts](../../../backend/src/providers/video/geminiRequest.ts) | 5 | 5 |
| [backend/src/services/extractionCache.ts](../../../backend/src/services/extractionCache.ts) | 3 | 0 |
| [backend/src/stages/findEvidence.ts](../../../backend/src/stages/findEvidence.ts) | 29 | 0 |
| [backend/src/stages/findP0.test.ts](../../../backend/src/stages/findP0.test.ts) | 81 | 0 |
| [backend/src/stages/findRouting.test.ts](../../../backend/src/stages/findRouting.test.ts) | 139 | 0 |
| [backend/src/stages/findRouting.ts](../../../backend/src/stages/findRouting.ts) | 335 | 0 |
| [backend/src/stages/findVideoPolicy.test.ts](../../../backend/src/stages/findVideoPolicy.test.ts) | 294 | 0 |
| [backend/src/stages/findVideoPolicy.ts](../../../backend/src/stages/findVideoPolicy.ts) | 156 | 0 |
| [backend/src/stages/gate.ts](../../../backend/src/stages/gate.ts) | 2 | 2 |
| [backend/src/stages/progressiveExtract.ts](../../../backend/src/stages/progressiveExtract.ts) | 194 | 21 |
| [backend/src/user-import/ImportProgressRepository.ts](../../../backend/src/user-import/ImportProgressRepository.ts) | 29 | 3 |
| [backend/src/user-import/find/queryService.ts](../../../backend/src/user-import/find/queryService.ts) | 6 | 4 |
| [backend/src/user-import/find/schema.ts](../../../backend/src/user-import/find/schema.ts) | 6 | 0 |
| [backend/src/user-import/share/assessment.ts](../../../backend/src/user-import/share/assessment.ts) | 6 | 2 |
| [backend/src/workers/ingestionRuntime.ts](../../../backend/src/workers/ingestionRuntime.ts) | 3 | 2 |
| [supabase/functions/find-youtube-visual/index.ts](../../../supabase/functions/find-youtube-visual/index.ts) | 1 | 1 |
| [supabase/migrations/20261228120000_find_video_coverage.sql](../../../supabase/migrations/20261228120000_find_video_coverage.sql) | 29 | 0 |

## Static interface inventory

Scanned 227 TypeScript files under backend/src in user-import, content-source, place, product-observation, product-intelligence, tokens, finops, stages, providers, media, plus services/extractionCache.ts, pipeline/productLinkPreview.ts, workers/ingestionRuntime.ts and index.ts. Excluded test, fixture, in-memory and integration-runner paths. Lists show literal references in this scope, including some adjacent shared functionality. Dynamic names, wrappers and SQL-internal joins require separate tracing. A reference alone cannot prove an enabled capability. The first link is an example caller.

### Route declarations

| Method and path | Handler |
|---|---|
| `GET /places/:placeId/photo` | [routes.ts L95](../../../backend/src/place/routes.ts#L95) |
| `POST /places/:placeId/photo/google` | [routes.ts L96](../../../backend/src/place/routes.ts#L96) |
| `GET /places` | [routes.ts L97](../../../backend/src/place/routes.ts#L97) |
| `DELETE /places/:saveId` | [routes.ts L106](../../../backend/src/place/routes.ts#L106) |
| `POST /places/:saveId/restore` | [routes.ts L107](../../../backend/src/place/routes.ts#L107) |
| `POST /admin/tokens/policies` | [routes.ts L22](../../../backend/src/tokens/routes.ts#L22) |
| `PUT /admin/tokens/accounts/:id` | [routes.ts L34](../../../backend/src/tokens/routes.ts#L34) |
| `POST /admin/tokens/accounts/:id/grants` | [routes.ts L41](../../../backend/src/tokens/routes.ts#L41) |
| `GET /tokens/balance` | [routes.ts L48](../../../backend/src/tokens/routes.ts#L48) |
| `GET /tokens/activity` | [routes.ts L55](../../../backend/src/tokens/routes.ts#L55) |
| `POST /tokens/finds/:id/retry` | [routes.ts L91](../../../backend/src/tokens/routes.ts#L91) |
| `GET /tokens/finds/:id` | [routes.ts L91](../../../backend/src/tokens/routes.ts#L91) |
| `GET /finds` | [routes.ts L52](../../../backend/src/user-import/find/routes.ts#L52) |
| `POST /finds/:findId/products/:resultId/listing` | [routes.ts L53](../../../backend/src/user-import/find/routes.ts#L53) |
| `POST /finds/private-products/:resultId/shopping` | [routes.ts L54](../../../backend/src/user-import/find/routes.ts#L54) |
| `DELETE /finds/private-products/:resultId` | [routes.ts L55](../../../backend/src/user-import/find/routes.ts#L55) |
| `GET /finds/private-products` | [routes.ts L56](../../../backend/src/user-import/find/routes.ts#L56) |
| `POST /finds/:findId/private-products/:resultId` | [routes.ts L57](../../../backend/src/user-import/find/routes.ts#L57) |
| `GET /finds/counts` | [routes.ts L58](../../../backend/src/user-import/find/routes.ts#L58) |
| `GET /finds/sources` | [routes.ts L59](../../../backend/src/user-import/find/routes.ts#L59) |
| `GET /finds/:findId/source-results` | [routes.ts L60](../../../backend/src/user-import/find/routes.ts#L60) |
| `POST /finds/batch` | [routes.ts L61](../../../backend/src/user-import/find/routes.ts#L61) |
| `GET /finds/:findId` | [routes.ts L62](../../../backend/src/user-import/find/routes.ts#L62) |
| `DELETE /finds/:findId` | [routes.ts L66](../../../backend/src/user-import/find/routes.ts#L66) |
| `POST /finds/:findId/retry` | [routes.ts L70](../../../backend/src/user-import/find/routes.ts#L70) |
| `DELETE /finds/:findId/${segment}/:resultId` | [routes.ts L76](../../../backend/src/user-import/find/routes.ts#L76) |
| `POST /finds/:findId/${segment}/:resultId/restore` | [routes.ts L79](../../../backend/src/user-import/find/routes.ts#L79) |
| `DELETE /finds/:findId/suggestions/:resultId/:candidateKey` | [routes.ts L89](../../../backend/src/user-import/find/routes.ts#L89) |
| `POST /finds/:findId/suggestions/:resultId/:candidateKey/restore` | [routes.ts L90](../../../backend/src/user-import/find/routes.ts#L90) |
| `PATCH /finds/:findId/intent` | [routes.ts L91](../../../backend/src/user-import/find/routes.ts#L91) |
| `GET /finds/:findId/suggestions` | [routes.ts L97](../../../backend/src/user-import/find/routes.ts#L97) |
| `POST /finds/:findId/suggestions` | [routes.ts L101](../../../backend/src/user-import/find/routes.ts#L101) |
| `POST /finds/media/uploads` | [routes.ts L21](../../../backend/src/user-import/media/routes.ts#L21) |
| `GET /finds/media/uploads/:uploadId` | [routes.ts L22](../../../backend/src/user-import/media/routes.ts#L22) |
| `POST /finds/media/uploads/:uploadId/complete` | [routes.ts L23](../../../backend/src/user-import/media/routes.ts#L23) |
| `DELETE /finds/media/uploads/:uploadId` | [routes.ts L24](../../../backend/src/user-import/media/routes.ts#L24) |
| `GET /finds/:findId/media/:variant` | [routes.ts L25](../../../backend/src/user-import/media/routes.ts#L25) |
| `GET /imports` | [routes.ts L202](../../../backend/src/user-import/routes.ts#L202) |
| `POST /imports` | [routes.ts L203](../../../backend/src/user-import/routes.ts#L203) |
| `POST /imports/:importId/retry` | [routes.ts L210](../../../backend/src/user-import/routes.ts#L210) |
| `DELETE /imports/:importId` | [routes.ts L211](../../../backend/src/user-import/routes.ts#L211) |
| `GET /imports/history` | [reviewRoutes.ts L26](../../../backend/src/user-import/share/reviewRoutes.ts#L26) |
| `GET /imports/:importId/review` | [reviewRoutes.ts L27](../../../backend/src/user-import/share/reviewRoutes.ts#L27) |
| `POST /imports/:importId/review` | [reviewRoutes.ts L28](../../../backend/src/user-import/share/reviewRoutes.ts#L28) |
| `POST /imports/accept` | [routes.ts L25](../../../backend/src/user-import/share/routes.ts#L25) |
| `PATCH /imports/:importId/intent` | [routes.ts L42](../../../backend/src/user-import/share/routes.ts#L42) |
| `GET /imports/:importId/intent` | [routes.ts L57](../../../backend/src/user-import/share/routes.ts#L57) |

### Database and storage names

| Identifier | Example | Literal references |
|---|---|---:|
| `canonical_products` | [productLinkPreview.ts L386](../../../backend/src/pipeline/productLinkPreview.ts#L386) | 2 |
| `catalog_aliases` | [SupabaseCatalogRepository.ts L87](../../../backend/src/product-intelligence/catalog/SupabaseCatalogRepository.ts#L87) | 3 |
| `catalog_products` | [SupabaseCatalogRepository.ts L66](../../../backend/src/product-intelligence/catalog/SupabaseCatalogRepository.ts#L66) | 14 |
| `collection_media` | [orchestrator.ts L387](../../../backend/src/stages/orchestrator.ts#L387) | 1 |
| `content_source_import_progress` | [ImportProgressRepository.ts L56](../../../backend/src/user-import/ImportProgressRepository.ts#L56) | 6 |
| `content_source_places` | [SupabasePlaceRepository.ts L344](../../../backend/src/place/SupabasePlaceRepository.ts#L344) | 7 |
| `content_source_products` | [SupabaseContentSourceRepository.ts L232](../../../backend/src/content-source/SupabaseContentSourceRepository.ts#L232) | 13 |
| `content_sources` | [SupabaseContentSourceRepository.ts L64](../../../backend/src/content-source/SupabaseContentSourceRepository.ts#L64) | 12 |
| `create_action_receipts` | [createReplay.ts L29](../../../backend/src/tokens/createReplay.ts#L29) | 3 |
| `creator_product_aliases` | [productLinkPreview.ts L1003](../../../backend/src/pipeline/productLinkPreview.ts#L1003) | 2 |
| `finops_events` | [meter.ts L37](../../../backend/src/finops/meter.ts#L37) | 2 |
| `finops_operations` | [meter.ts L26](../../../backend/src/finops/meter.ts#L26) | 4 |
| `ingest_draft_products` | [index.ts L545](../../../backend/src/index.ts#L545) | 4 |
| `ingest_extractions` | [index.ts L512](../../../backend/src/index.ts#L512) | 2 |
| `ingest_frame_assets` | [orchestrator.ts L302](../../../backend/src/stages/orchestrator.ts#L302) | 1 |
| `ingest_pipeline_runs` | [orchestrator.ts L58](../../../backend/src/stages/orchestrator.ts#L58) | 2 |
| `ingest_requests` | [index.ts L277](../../../backend/src/index.ts#L277) | 14 |
| `places` | [SupabasePlaceRepository.ts L287](../../../backend/src/place/SupabasePlaceRepository.ts#L287) | 8 |
| `private_product_findings` | [queryService.ts L215](../../../backend/src/user-import/find/queryService.ts#L215) | 1 |
| `product_match_history` | [SupabaseCatalogRepository.ts L295](../../../backend/src/product-intelligence/catalog/SupabaseCatalogRepository.ts#L295) | 1 |
| `product_search_responses` | [SupabaseCatalogRepository.ts L274](../../../backend/src/product-intelligence/catalog/SupabaseCatalogRepository.ts#L274) | 2 |
| `share_acceptance_receipts` | [recovery.ts L65](../../../backend/src/user-import/share/recovery.ts#L65) | 1 |
| `token_child_work` | [childWork.ts L15](../../../backend/src/tokens/childWork.ts#L15) | 4 |
| `token_jobs` | [meter.ts L57](../../../backend/src/finops/meter.ts#L57) | 5 |
| `token_policies` | [routes.ts L30](../../../backend/src/tokens/routes.ts#L30) | 1 |
| `token_wallets` | [routes.ts L49](../../../backend/src/tokens/routes.ts#L49) | 1 |
| `user_import_product_reviews` | [reviewService.ts L24](../../../backend/src/user-import/share/reviewService.ts#L24) | 1 |
| `user_imports` | [PlaceLeadPhotoService.ts L28](../../../backend/src/place/photos/PlaceLeadPhotoService.ts#L28) | 16 |
| `user_place_save_sources` | [SupabasePlaceRepository.ts L416](../../../backend/src/place/SupabasePlaceRepository.ts#L416) | 3 |
| `user_place_saves` | [SupabasePlaceRepository.ts L435](../../../backend/src/place/SupabasePlaceRepository.ts#L435) | 2 |
| `video_extraction_cache` | [SupabasePlaceRepository.ts L254](../../../backend/src/place/SupabasePlaceRepository.ts#L254) | 3 |
| `video_products` | [productResolveQueue.ts L85](../../../backend/src/product-intelligence/jobs/productResolveQueue.ts#L85) | 2 |
| `videos` | [SupabasePlaceRepository.ts L267](../../../backend/src/place/SupabasePlaceRepository.ts#L267) | 1 |

### RPC names

| Identifier | Example | Literal references |
|---|---|---:|
| `create_action_claim` | [createReplay.ts L22](../../../backend/src/tokens/createReplay.ts#L22) | 1 |
| `create_dispatch_prepare` | [index.ts L433](../../../backend/src/index.ts#L433) | 1 |
| `find_accept_suggestion` | [reviewService.ts L68](../../../backend/src/user-import/share/reviewService.ts#L68) | 1 |
| `find_apply_note_target` | [stashSync.ts L57](../../../backend/src/user-import/find/stashSync.ts#L57) | 1 |
| `find_claim_offer_retry` | [offerRecovery.ts L14](../../../backend/src/content-source/jobs/offerRecovery.ts#L14) | 1 |
| `find_claim_stash_sync` | [stashSync.ts L47](../../../backend/src/user-import/find/stashSync.ts#L47) | 1 |
| `find_claim_visual_recovery` | [createResolvingProcessor.ts L75](../../../backend/src/content-source/processing/createResolvingProcessor.ts#L75) | 1 |
| `find_commit_offers` | [SupabaseContentSourceRepository.ts L335](../../../backend/src/content-source/SupabaseContentSourceRepository.ts#L335) | 1 |
| `find_detail` | [stashSync.ts L52](../../../backend/src/user-import/find/stashSync.ts#L52) | 1 |
| `find_finish_stash_sync` | [stashSync.ts L72](../../../backend/src/user-import/find/stashSync.ts#L72) | 1 |
| `find_history_merchants` | [queryService.ts L89](../../../backend/src/user-import/find/queryService.ts#L89) | 1 |
| `find_image_attributions` | [attribution.ts L6](../../../backend/src/user-import/media/attribution.ts#L6) | 1 |
| `find_media_command` | [factory.ts L9](../../../backend/src/user-import/media/factory.ts#L9) | 1 |
| `find_outcome_memberships` | [membershipQuery.ts L9](../../../backend/src/user-import/find/membershipQuery.ts#L9) | 1 |
| `find_place_membership` | [SupabasePlaceRepository.ts L193](../../../backend/src/place/SupabasePlaceRepository.ts#L193) | 1 |
| `find_product_shopping_action` | [queryService.ts L160](../../../backend/src/user-import/find/queryService.ts#L160) | 1 |
| `find_query` | [queryService.ts L225](../../../backend/src/user-import/find/queryService.ts#L225) | 2 |
| `find_reconcile_delivery` | [terminalDelivery.ts L8](../../../backend/src/user-import/find/terminalDelivery.ts#L8) | 1 |
| `find_request_market` | [queryService.ts L262](../../../backend/src/user-import/find/queryService.ts#L262) | 1 |
| `find_result_action` | [queryService.ts L299](../../../backend/src/user-import/find/queryService.ts#L299) | 1 |
| `find_retire_place_hypotheses` | [SupabasePlaceRepository.ts L466](../../../backend/src/place/SupabasePlaceRepository.ts#L466) | 1 |
| `find_saved_shopping_options` | [queryService.ts L169](../../../backend/src/user-import/find/queryService.ts#L169) | 1 |
| `find_source_preview_save_ids` | [queryService.ts L152](../../../backend/src/user-import/find/queryService.ts#L152) | 1 |
| `find_video_remaining_micros` | [findVideoPolicy.ts L134](../../../backend/src/stages/findVideoPolicy.ts#L134) | 2 |
| `find_youtube_video_step` | [geminiFindVideo.ts L301](../../../backend/src/providers/video/geminiFindVideo.ts#L301) | 1 |
| `first_public_release_ready` | [schema.ts L19](../../../backend/src/user-import/find/schema.ts#L19) | 1 |
| `fleet_limits_ready` | [schema.ts L14](../../../backend/src/user-import/find/schema.ts#L14) | 1 |
| `import_work_claim` | [ImportProgressRepository.ts L45](../../../backend/src/user-import/ImportProgressRepository.ts#L45) | 1 |
| `import_work_current` | [ImportProgressRepository.ts L89](../../../backend/src/user-import/ImportProgressRepository.ts#L89) | 1 |
| `import_work_release` | [ImportProgressRepository.ts L95](../../../backend/src/user-import/ImportProgressRepository.ts#L95) | 1 |
| `import_work_renew` | [ImportProgressRepository.ts L75](../../../backend/src/user-import/ImportProgressRepository.ts#L75) | 2 |
| `mystash_session_allowed` | [schema.ts L22](../../../backend/src/user-import/find/schema.ts#L22) | 1 |
| `place_attach_import` | [SupabasePlaceRepository.ts L407](../../../backend/src/place/SupabasePlaceRepository.ts#L407) | 1 |
| `place_mark_resolved` | [SupabasePlaceRepository.ts L401](../../../backend/src/place/SupabasePlaceRepository.ts#L401) | 1 |
| `place_resolve_hypothesis` | [SupabasePlaceRepository.ts L387](../../../backend/src/place/SupabasePlaceRepository.ts#L387) | 1 |
| `place_upgrade_save` | [SupabasePlaceRepository.ts L460](../../../backend/src/place/SupabasePlaceRepository.ts#L460) | 1 |
| `place_upsert_hypothesis` | [SupabasePlaceRepository.ts L380](../../../backend/src/place/SupabasePlaceRepository.ts#L380) | 1 |
| `private_product_finding_remove` | [queryService.ts L179](../../../backend/src/user-import/find/queryService.ts#L179) | 1 |
| `private_product_finding_save` | [queryService.ts L222](../../../backend/src/user-import/find/queryService.ts#L222) | 1 |
| `private_product_findings_read` | [queryService.ts L213](../../../backend/src/user-import/find/queryService.ts#L213) | 1 |
| `private_product_preview_keep` | [factory.ts L38](../../../backend/src/user-import/media/factory.ts#L38) | 1 |
| `product_observation_schema_version` | [schema.ts L17](../../../backend/src/user-import/find/schema.ts#L17) | 1 |
| `share_accept` | [service.ts L28](../../../backend/src/user-import/share/service.ts#L28) | 1 |
| `share_accept_with_intent` | [service.ts L29](../../../backend/src/user-import/share/service.ts#L29) | 1 |
| `share_review_claim` | [reviewService.ts L43](../../../backend/src/user-import/share/reviewService.ts#L43) | 1 |
| `share_update_intent` | [service.ts L32](../../../backend/src/user-import/share/service.ts#L32) | 1 |
| `stash_finding_page_read` | [queryService.ts L209](../../../backend/src/user-import/find/queryService.ts#L209) | 1 |
| `stash_place_facets_page` | [SupabasePlaceRepository.ts L165](../../../backend/src/place/SupabasePlaceRepository.ts#L165) | 1 |
| `stash_place_facets_store` | [SupabasePlaceRepository.ts L176](../../../backend/src/place/SupabasePlaceRepository.ts#L176) | 1 |
| `stash_place_revision` | [SupabasePlaceRepository.ts L182](../../../backend/src/place/SupabasePlaceRepository.ts#L182) | 1 |
| `stash_place_window` | [SupabasePlaceRepository.ts L187](../../../backend/src/place/SupabasePlaceRepository.ts#L187) | 1 |
| `token_activity_page` | [routes.ts L62](../../../backend/src/tokens/routes.ts#L62) | 1 |
| `token_check_health` | [recovery.ts L99](../../../backend/src/user-import/share/recovery.ts#L99) | 1 |
| `token_enroll` | [routes.ts L38](../../../backend/src/tokens/routes.ts#L38) | 1 |
| `token_open_child` | [childWork.ts L8](../../../backend/src/tokens/childWork.ts#L8) | 1 |
| `token_refresh` | [routes.ts L52](../../../backend/src/tokens/routes.ts#L52) | 2 |
| `token_release_contract` | [runtime.ts L7](../../../backend/src/tokens/runtime.ts#L7) | 1 |
| `token_reserve` | [routes.ts L85](../../../backend/src/tokens/routes.ts#L85) | 2 |
| `token_sweep` | [recovery.ts L95](../../../backend/src/user-import/share/recovery.ts#L95) | 1 |
| `token_topup` | [routes.ts L45](../../../backend/src/tokens/routes.ts#L45) | 1 |

### Configuration switches and credential names

| Identifier | Example | Literal references |
|---|---|---:|
| `CATALOG_VERIFICATION_VERSION` | [config.ts L64](../../../backend/src/product-intelligence/config.ts#L64) | 1 |
| `CREATOR_AI_FALLBACK` | [TavilyMerchantExtractor.ts L24](../../../backend/src/product-intelligence/enrichment/TavilyMerchantExtractor.ts#L24) | 1 |
| `EXPO_PUBLIC_SUPABASE_URL` | [contract.ts L48](../../../backend/src/place/photos/contract.ts#L48) | 1 |
| `FIND_GEMINI_REGIONAL_WORKER` | [geminiAccess.ts L4](../../../backend/src/providers/video/geminiAccess.ts#L4) | 3 |
| `FIND_GEMINI_VISUAL_FIRST` | [GeminiFirstVisual.ts L109](../../../backend/src/media/GeminiFirstVisual.ts#L109) | 1 |
| `FIND_GEMINI_YOUTUBE_FALLBACK` | [index.ts L139](../../../backend/src/index.ts#L139) | 4 |
| `FIND_IMAGE_INGESTION_ENABLED` | [routes.ts L32](../../../backend/src/user-import/media/routes.ts#L32) | 1 |
| `FIND_MEASUREMENT_ENABLED` | [terminalDelivery.ts L5](../../../backend/src/user-import/find/terminalDelivery.ts#L5) | 1 |
| `FIND_NOTIFICATIONS_ENABLED` | [terminalDelivery.ts L4](../../../backend/src/user-import/find/terminalDelivery.ts#L4) | 1 |
| `FIND_OFFICIAL_PHOTO_HOSTS` | [PlacePhotoService.ts L42](../../../backend/src/place/photos/PlacePhotoService.ts#L42) | 2 |
| `FIND_PUBLIC_PLACE_IMAGES` | [createResolvingProcessor.ts L65](../../../backend/src/content-source/processing/createResolvingProcessor.ts#L65) | 2 |
| `FIND_REUSABLE_PRODUCT_IMAGE_HOSTS` | [createResolvingProcessor.ts L39](../../../backend/src/content-source/processing/createResolvingProcessor.ts#L39) | 3 |
| `FIND_SCOPED_BRANCHES_ENABLED` | [factory.ts L19](../../../backend/src/content-source/factory.ts#L19) | 4 |
| `FIND_TEST_PG_SOCKET` | [merchantActionIntegration.ts L13](../../../backend/src/content-source/processing/merchantActionIntegration.ts#L13) | 1 |
| `FIND_V2_PERCENT` | [findVideoPolicy.ts L15](../../../backend/src/stages/findVideoPolicy.ts#L15) | 1 |
| `FIND_VIDEO_VERSION` | [ContentSourceProcessor.ts L99](../../../backend/src/content-source/processing/ContentSourceProcessor.ts#L99) | 4 |
| `FIND_VISUAL_BENCHMARK` | [GeminiFirstVisual.ts L108](../../../backend/src/media/GeminiFirstVisual.ts#L108) | 1 |
| `FIND_VISUAL_RECOVERY` | [ContentSourceProcessor.ts L262](../../../backend/src/content-source/processing/ContentSourceProcessor.ts#L262) | 2 |
| `FIND_WHISPER_BIN` | [findSpeech.ts L59](../../../backend/src/media/findSpeech.ts#L59) | 1 |
| `FIND_WHISPER_MODEL` | [findSpeech.ts L58](../../../backend/src/media/findSpeech.ts#L58) | 1 |
| `FIND_YOUTUBE_PROBE_VIDEO_ID` | [youtubeProbe.ts L19](../../../backend/src/providers/video/youtubeProbe.ts#L19) | 1 |
| `FINOPS_BILLING_SCOPE` | [meter.ts L95](../../../backend/src/finops/meter.ts#L95) | 1 |
| `FINOPS_METERING_ENABLED` | [ContentSourceProcessor.ts L263](../../../backend/src/content-source/processing/ContentSourceProcessor.ts#L263) | 6 |
| `GEMINI_API_KEY` | [index.ts L141](../../../backend/src/index.ts#L141) | 4 |
| `GOOGLE_APPLICATION_CREDENTIALS` | [GoogleVisionLogoProvider.ts L17](../../../backend/src/providers/logo/GoogleVisionLogoProvider.ts#L17) | 2 |
| `GOOGLE_CSE_API_KEY` | [config.ts L62](../../../backend/src/product-intelligence/config.ts#L62) | 1 |
| `GOOGLE_CSE_ID` | [config.ts L63](../../../backend/src/product-intelligence/config.ts#L63) | 1 |
| `GOOGLE_PLACES_API_KEY` | [createResolvingProcessor.ts L96](../../../backend/src/content-source/processing/createResolvingProcessor.ts#L96) | 3 |
| `INGEST_WORKER_EMBEDDED` | [index.ts L718](../../../backend/src/index.ts#L718) | 1 |
| `MYSTASH_DIAGNOSTICS_JOB_MAX_AGE_MS` | [index.ts L86](../../../backend/src/index.ts#L86) | 1 |
| `MYSTASH_DIAGNOSTICS_WORKER_PROBE` | [index.ts L85](../../../backend/src/index.ts#L85) | 1 |
| `MYSTASH_POOL_ROLE` | [index.ts L718](../../../backend/src/index.ts#L718) | 2 |
| `MYSTASH_SEARCH_OUTBOX` | [recovery.ts L106](../../../backend/src/user-import/share/recovery.ts#L106) | 1 |
| `MYSTASH_TOKEN_PILOT_ENABLED` | [meter.ts L51](../../../backend/src/finops/meter.ts#L51) | 8 |
| `MYSTASH_YOUTUBE_PYTHON` | [YtDlpVideoProvider.ts L96](../../../backend/src/providers/video/YtDlpVideoProvider.ts#L96) | 1 |
| `NODE_ENV` | [index.ts L729](../../../backend/src/index.ts#L729) | 1 |
| `OPENAI_API_KEY` | [productLinkPreview.ts L602](../../../backend/src/pipeline/productLinkPreview.ts#L602) | 1 |
| `PORT` | [index.ts L75](../../../backend/src/index.ts#L75) | 1 |
| `PRODUCT_INTELLIGENCE_ENABLED` | [config.ts L46](../../../backend/src/product-intelligence/config.ts#L46) | 1 |
| `PRODUCT_RESOLVE_BACKGROUND` | [config.ts L54](../../../backend/src/product-intelligence/config.ts#L54) | 1 |
| `PRODUCT_SEARCH_PROVIDER` | [config.ts L60](../../../backend/src/product-intelligence/config.ts#L60) | 1 |
| `RENDER_GIT_COMMIT` | [index.ts L140](../../../backend/src/index.ts#L140) | 1 |
| `SERPER_API_KEY` | [config.ts L61](../../../backend/src/product-intelligence/config.ts#L61) | 1 |
| `SHARE_ACCEPT_ENABLED` | [recovery.ts L83](../../../backend/src/user-import/share/recovery.ts#L83) | 3 |
| `SHARE_INTENT_ENABLED` | [UserImportService.ts L221](../../../backend/src/user-import/UserImportService.ts#L221) | 3 |
| `SHARE_SUGGESTIONS_ENABLED` | [createResolvingProcessor.ts L38](../../../backend/src/content-source/processing/createResolvingProcessor.ts#L38) | 3 |
| `SUPABASE_SERVICE_ROLE_KEY` | [geminiAccess.ts L7](../../../backend/src/providers/video/geminiAccess.ts#L7) | 1 |
| `SUPABASE_URL` | [contract.ts L48](../../../backend/src/place/photos/contract.ts#L48) | 2 |
| `TAVILY_API_KEY` | [productLinkPreview.ts L717](../../../backend/src/pipeline/productLinkPreview.ts#L717) | 2 |

## SQL history by topic

File names containing find, import, content_source, token, finops, place, product_observation or share_accept. Historical migrations can replace earlier definitions. This list does not imply application order in the scratch runner or live deployment.

- [20260920120000_user_imports.sql](../../../supabase/migrations/20260920120000_user_imports.sql)
- [20260920140000_content_sources.sql](../../../supabase/migrations/20260920140000_content_sources.sql)
- [20260920160000_content_source_products.sql](../../../supabase/migrations/20260920160000_content_source_products.sql)
- [20260922140000_user_import_timeout.sql](../../../supabase/migrations/20260922140000_user_import_timeout.sql)
- [20260928120000_content_source_product_attachment.sql](../../../supabase/migrations/20260928120000_content_source_product_attachment.sql)
- [20260930150000_places.sql](../../../supabase/migrations/20260930150000_places.sql)
- [20260930160000_place_pending_resolution.sql](../../../supabase/migrations/20260930160000_place_pending_resolution.sql)
- [20261028120000_user_import_result_reporting.sql](../../../supabase/migrations/20261028120000_user_import_result_reporting.sql)
- [20261028130000_places_reliability.sql](../../../supabase/migrations/20261028130000_places_reliability.sql)
- [20261102120000_share_acceptance.sql](../../../supabase/migrations/20261102120000_share_acceptance.sql)
- [20261103120000_find_foundations.sql](../../../supabase/migrations/20261103120000_find_foundations.sql)
- [20261103130000_find_queries.sql](../../../supabase/migrations/20261103130000_find_queries.sql)
- [20261103150000_find_private_images.sql](../../../supabase/migrations/20261103150000_find_private_images.sql)
- [20261103160000_find_notifications_measurement.sql](../../../supabase/migrations/20261103160000_find_notifications_measurement.sql)
- [20261103170000_find_import_work_assert_fix.sql](../../../supabase/migrations/20261103170000_find_import_work_assert_fix.sql)
- [20261104120000_find_source_filter.sql](../../../supabase/migrations/20261104120000_find_source_filter.sql)
- [20261104130000_find_stash_sources.sql](../../../supabase/migrations/20261104130000_find_stash_sources.sql)
- [20261111170000_find_useful_completion.sql](../../../supabase/migrations/20261111170000_find_useful_completion.sql)
- [20261127120000_product_observations_media.sql](../../../supabase/migrations/20261127120000_product_observations_media.sql)
- [20261129120000_find_merchant_actions.sql](../../../supabase/migrations/20261129120000_find_merchant_actions.sql)
- [20261130130000_find_auto_save_listings.sql](../../../supabase/migrations/20261130130000_find_auto_save_listings.sql)
- [20261203140000_find_stash_source_memberships.sql](../../../supabase/migrations/20261203140000_find_stash_source_memberships.sql)
- [20261206170000_saved_find_shopping_options.sql](../../../supabase/migrations/20261206170000_saved_find_shopping_options.sql)
- [20261207110000_find_history_merchants.sql](../../../supabase/migrations/20261207110000_find_history_merchants.sql)
- [20261208120000_finops_metering.sql](../../../supabase/migrations/20261208120000_finops_metering.sql)
- [20261208130000_share_accept_with_intent.sql](../../../supabase/migrations/20261208130000_share_accept_with_intent.sql)
- [20261208140000_find_branch_coverage.sql](../../../supabase/migrations/20261208140000_find_branch_coverage.sql)
- [20261208150000_find_note_target.sql](../../../supabase/migrations/20261208150000_find_note_target.sql)
- [20261208160000_find_visual_recovery.sql](../../../supabase/migrations/20261208160000_find_visual_recovery.sql)
- [20261208170000_place_official_photo.sql](../../../supabase/migrations/20261208170000_place_official_photo.sql)
- [20261208180000_find_progressive_offer_revision.sql](../../../supabase/migrations/20261208180000_find_progressive_offer_revision.sql)
- [20261208190000_find_identity_refinement.sql](../../../supabase/migrations/20261208190000_find_identity_refinement.sql)
- [20261208200000_find_youtube_video.sql](../../../supabase/migrations/20261208200000_find_youtube_video.sql)
- [20261209090000_place_image_cache.sql](../../../supabase/migrations/20261209090000_place_image_cache.sql)
- [20261209100000_finops_reconcile_dec8_ist.sql](../../../supabase/migrations/20261209100000_finops_reconcile_dec8_ist.sql)
- [20261209110000_token_wallet.sql](../../../supabase/migrations/20261209110000_token_wallet.sql)
- [20261209120000_token_dispatch_safety.sql](../../../supabase/migrations/20261209120000_token_dispatch_safety.sql)
- [20261210010000_token_settlement.sql](../../../supabase/migrations/20261210010000_token_settlement.sql)
- [20261210040000_source_place_previews.sql](../../../supabase/migrations/20261210040000_source_place_previews.sql)
- [20261210080000_find_membership_counts.sql](../../../supabase/migrations/20261210080000_find_membership_counts.sql)
- [20261210110000_place_page_partitions.sql](../../../supabase/migrations/20261210110000_place_page_partitions.sql)
- [20261210120000_find_outcome_batch_projection.sql](../../../supabase/migrations/20261210120000_find_outcome_batch_projection.sql)
- [20261210150000_find_history_source_states.sql](../../../supabase/migrations/20261210150000_find_history_source_states.sql)
- [20261210170000_find_batch_status_flags.sql](../../../supabase/migrations/20261210170000_find_batch_status_flags.sql)
- [20261210180000_place_window_expansion.sql](../../../supabase/migrations/20261210180000_place_window_expansion.sql)
- [20261210190000_find_history_counts_index.sql](../../../supabase/migrations/20261210190000_find_history_counts_index.sql)
- [20261210200000_stash_place_category_index.sql](../../../supabase/migrations/20261210200000_stash_place_category_index.sql)
- [20261213100000_find_detail_model.sql](../../../supabase/migrations/20261213100000_find_detail_model.sql)
- [20261214010000_token_activity.sql](../../../supabase/migrations/20261214010000_token_activity.sql)
- [20261222000000_default_token_enrollment.sql](../../../supabase/migrations/20261222000000_default_token_enrollment.sql)
- [20261228120000_find_video_coverage.sql](../../../supabase/migrations/20261228120000_find_video_coverage.sql)
