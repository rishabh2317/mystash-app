# Current UI refinement handoff · 10 December 2026

Continue in `/Users/rishabh/.codex/worktrees/0eb0/Mystash` on `codex/ui-refinement`. This checkout incorporates the Creator Analytics fix from `9845ba8` and the reconciled local work. Check the current HEAD with `git status -sb` and `git log -1`. Build the APK after the UI pass. The November handoff below is historical.

# Mystash development handoff — 11 November 2026

## Start here

Continue in the **same existing working tree and branch**. This is a handoff of completed local development and pending device acceptance, not authorization to start a new rollout.

- Working directory: `/Users/rishabh/.codex/worktrees/0eb0/Mystash`
- Branch: `codex/share-v2-pilot`
- HEAD verified at handoff: `517618b65e4845e23b8d6726c2b7e255aff32520`
- User wants to continue development in a new chat using these exact files. No new chat, branch or worktree was created.
- First run `pwd`, `git branch --show-current`, `git rev-parse HEAD`, `git status --short`; inspect changes before editing. Runtime addresses/PIDs are snapshots and must be rechecked.
- All dirty files listed below are existing work. The inventory is **not a commit allowlist**.

## Non-negotiable preservation and execution constraints

Preserve all source code and uncommitted work. Do not use reset, clean, checkout/restore, stash, broad replacements, branch changes or another worktree to discard/move it.

The intentionally modified `backend/docs/SHARE_TO_MYSTASH_V2.md` must remain **byte-for-byte preserved and uncommitted**. Its SHA-256 is:

`9c1d9ade39a3d63b1bb16a1bc8926dabc9f08fc468a2651c7fdb579ca9eb9a43`

Current work is local only: no commit, push, deployment, live migration, production flag activation, paid provisioning or APK/release build without fresh authorization. Older approvals in the long conversation concerned older checkpoints; do not infer a new deployment approval from them. The user did authorize restarting the local API and Expo Go; those restarts have been done.

Preserve product hero/gallery image behavior and the 32 deterministic image-parity fixtures. Do not alter extraction, automatic Stash saving, ownership/RLS, removal/restoration, notifications, Create publishing rules or unrelated UX while addressing a narrow issue. Mystash has no live users, so avoid speculative legacy compatibility; this does not authorize destructive data operations.

Do not print secrets, complete environment files, signed URLs or private user records. Local credentials already exist; discover their mechanisms without exposing values. Do not apply historical reprocessing automatically.

## Most recent completed fix — PlaceImage native-event crash

The user reported two Expo Go errors while viewing extracted places and supplied screenshots:

- `/Users/rishabh/Downloads/WhatsApp Image 2026-11-11 at 2.20.21 AM.jpeg`
- `/Users/rishabh/Downloads/WhatsApp Image 2026-11-11 at 2.20.32 AM.jpeg`

Both are the same confirmed bug introduced in the new photo-size callback: console warning about a released synthetic `nativeEvent`, followed by `Cannot read property 'layout' of null` in `components/place/PlaceImage.tsx`.

The old callback captured `event.nativeEvent.layout.width` inside a functional state updater. React Native could release/null the event before React evaluated that updater.

**Fix already implemented:** read `const nextWidth = event.nativeEvent.layout.width` synchronously, then capture only that number in the updater. Ignore nonfinite/zero widths. No extraction/backend behavior was changed for this fix.

`scripts/check-places-ui.cjs` now defers the actual component's width state updater, releases the fixture native event, then executes the updater. This reproduces and protects against the exact failure across existing light/dark/platform/width fixtures.

- Client TypeScript and focused lint passed.
- 14 image-cache tests passed.
- 100 Places/Create/Profile/Watch render/interaction checks passed, including the new released-event checks.
- Expo was sent a full reload after the fix; Metro rebuilt successfully. **The user has not yet confirmed successful retesting on the phone.** This is the immediate acceptance item.

A separate existing Expo Go Android remote-push import error was visible in Metro. It was initially investigated, but the screenshots proved the reported two errors were both synthetic-event failures. Experimental notification edits/new helper files were fully removed; `src/notifications/pushRegistration.ts` and `PushNotificationsHost.tsx` have no diff. Do not claim that the separate Expo Go push limitation was fixed. Do not suppress logs as a substitute for fixing the actual issue.

## Current local runtime

Last observed listeners:

- API PID `26104`, port `8788`, source-based runtime in this working tree.
- Expo/Metro PID `26113`, port `8082`, SDK 54, Expo Go LAN mode.
- Mac Wi-Fi IP `192.168.1.27`.
- Expo URL `exp://192.168.1.27:8082`.
- Client API URL `http://192.168.1.27:8788`.
- QR PNG `/private/tmp/mystash-expo-place-session-qr.png`.
- Expo exec session ID `88571` (may not be accessible from another chat; prefer port/process discovery).

API is supervised by launchd label `in.mystash.api`, using `/private/tmp/in.mystash.api.current.plist`. It runs `/usr/local/bin/node --import <repo>/backend/node_modules/tsx/dist/loader.mjs <repo>/backend/src/index.ts` with backend working directory. Existing runtime flags include `SHARE_INTENT_ENABLED=true` and `SHARE_SUGGESTIONS_ENABLED=true`; keep configured credentials/other flags intact rather than replacing the service with a bare start command.

API logs: `/private/tmp/mystash-current-api.out.log`, `/private/tmp/mystash-current-api.err.log`. These may contain provider/private context; inspect narrowly and redact before reporting.

The latest restart verified LAN `/health` returned `{ "ok": true }`, the photo route returned 401 without auth, and the Android bundle contained both the local API URL and session-cache implementation. This is not proof that every authenticated API/provider flow works.

Expo was started with:

```sh
REACT_NATIVE_PACKAGER_HOSTNAME=192.168.1.27 EXPO_PUBLIC_MYSTASH_INGEST_URL=http://192.168.1.27:8788 ./node_modules/.bin/expo start --go --lan --port 8082 --clear
```

Keep the phone and Mac on the same LAN. Recheck IP if networking changes. Expo Go cannot validate custom native Share v2/encrypted capture modules or Android remote push as an installed QA APK can.

Existing worker launchd plists are in `/private/tmp/in.mystash.{ingestion,notifications,analytics}.current.plist`. Earlier runtime PIDs were ingestion `17689`, notifications `17479`, analytics `17481`; those PIDs were **not reverified at handoff**. Do not report them as current or restart workers merely to refresh a photo-render fix. The API/Expo, not extraction workers, were restarted in the most recent request.

## Implemented Google place-photo integration

Read `backend/docs/PLACES_PHOTO_INTEGRATION.md`, then `backend/docs/PLACES_PHOTO_SESSION_REUSE.md` (the latter supersedes initial no-completed-cache behavior).

- Reuses canonical `places.id` / `provider_place_id` mapping and existing unique constraint; memberships remain private per owner. No matching or extraction changes to attach photos.
- Authenticated `GET /places/:placeId/photo?width=128|256|640&importId=<optional UUID>` authorizes active owner Stash membership or an owned non-hidden Find import with a resolved, non-retired source-place row.
- Existing Google API key; metadata mask `id,photos,attributions`; exact Google ID and photo prefix checked. Select one photo by dimensions/crop suitability and ordering, not semantic image classification.
- Server/provider implementation: `backend/src/place/photos/{contract.ts,GooglePlacePhotoProvider.ts,PlacePhotoService.ts,routes.ts,photos.test.ts}`; registration `backend/src/place/routes.ts`.
- Reusable `components/place/PlaceImage.tsx`; used by `PlaceCard`, Find detail and activity thumbnails. Unresolved/missing photos use neutral location placeholders. Source-video posters are not presented as verified venue photos.
- Attribution controls expose Google Maps branding, author credits, original individual-photo link, provider/report links. Official logo assets in `assets/attribution/`.
- Existing Google integration was live-checked for two owned canonical places: four Google requests and two successful image downloads, memory only, zero database writes. This was before session caching; do not describe fixture cache savings as live-provider benchmarks.

## Session image reuse and loading — current behavior

User explicitly requested true session reuse. Implementation is in:

- `src/services/placeImageClient.ts`: centralized bounded LRU and request/retry handling.
- `src/services/placeImageMemory.ts`: memory-byte encoding, sizing and debounce helpers.
- `src/services/placeImages.ts`: real session/fetch adapter, auth/memory-warning lifecycle.
- `src/services/placeImageClient.test.ts`: 14 tests.
- `src/ui/useVisibleResource.ts`: focus/foreground/visibility gating, independent of analytics consent.
- `components/place/PlaceImage.tsx`: reusable rendering/credits and corrected layout handler.

Retains actual image bytes as in-memory data URIs plus attribution, not merely CDN URLs. No disk/native-prefetch/`Image.loadAsync`, Supabase Storage, AsyncStorage or SQLite persistence. Native Expo Image still has `cachePolicy="none"`; the JS session pool supplies data URIs. Installed Expo Image `loadAsync` can use disk cache and was deliberately avoided.

Keys: image source + verified canonical Google Place ID + size variant, with bounded app-canonical-ID aliases. Owner changes/sign-out cancel pending work and clear retained resources; session identity is checked before cached delivery. Token refresh/tab switches retain the session. Process exit clears memory; memory warnings clear the pool.

Defaults: 32 LRU entries / 24 MiB conservative managed-memory estimate; response limit 4 MiB. Estimated memory includes base64 string/decoded-size allowance/credits, not an exact whole-native-heap cap. Active views, temporary buffers and GC can add overhead. No promise of reuse after eviction, memory pressure or process termination. Different size variants may request separate photos.

Loading: 300 ms visibility debounce; queued cancellation; concurrency three; hits bypass queue; 600 ms offscreen grace before dropping component-held bytes. Width × density selects existing 128/256/640 variants, within caller caps. Generic native fetch errors are treated conservatively as offline/unreachable; there is no new native connectivity dependency. Resume/visibility changes permit reattempts.

Retries: bounded exponential backoff, at most three attempts; rate-limit cooldown/Retry-After; expiry triggers fresh metadata; transient CDN failures reuse the existing URI. Structured safe provider errors and backend aggregate counters added without altering extraction contracts. Image failures retain placeholders.

Monitoring: `placeImages.metrics()` reports local aggregate hits/misses, estimated avoided requests, requests/downloads, payload/display latency totals, retries/cancellation, LRU estimates/evictions. Backend `place.photo_counters` logs safe provider counters at debug level. No photo URLs or personal identifiers in these counters.

**Policy caveat remains unresolved:** memory-only Google-photo reuse is still caching under Google's published standard restrictions. The user requested this behavior; do not claim it is compliant merely because bytes are in memory. `EXPO_PUBLIC_GOOGLE_PLACE_PHOTO_SESSION_REUSE=false` disables completed Google retention; current local default is enabled. Confirm agreement permissions before distribution. The provider-specific reuse hook supports future appropriately licensed image sources.

Fixture measurement: 20 repeat views of one place/size produced one cold endpoint request, one byte download and 19 hits. Not a live cost/latency benchmark.

## Earlier uncommitted extraction and merchant work

Read `backend/docs/FIND_VIDEO_EVIDENCE_IMPROVEMENTS.md` before changing extraction. Current dirty work also includes shared merchant P0/P1 evidence changes; do not duplicate/revert them.

- Merchant states PAGE_VERIFIED, DISCOVERY_VERIFIED, UNRESOLVED, REJECTED; only first two usable. Discovery ranking is not independent page verification. Strict generation/variant and safe PDP checks remain.
- Merchant-only UNIQLO typed-SKU, Levi's brand/domain and route-word conflict fixes; preserve model/SKU query tokens independently of image queries.
- Find-only structured GPT-4o-mini observations/provenance, generic jacket-versus-jeans safeguards, progressive hypothesis retention and explicit place-locality preservation. No new larger model, agent, frame sampling or image-selection change.
- Generic/possible products are not automatically saved. Eligible confirmed results retain automatic Stash saving. Possible matches/styles use existing explicit Save/Dismiss machinery, with confirmed/suggested counts separate.
- Historical denim evidence includes Shorts IDs `whiDdYRALIU` and `ypyRj59jp9o`; report distinguishes recorded fixtures from bounded fresh provider calls. Do not rerun live calls or write historical records gratuitously.

Other dirty work predates the latest photo task: tactile filter tokens, Find capture/orb/status UI, source-based mixed Stash results/centralized cards, Settings/Profile copy/actions, merchant evidence. The entire inventory must be preserved even if the next task concerns only one component.

## Verification evidence and remaining acceptance

Most recent session-photo verification:

- Client focused suites: 57/57 passed (includes the 14 image-cache tests).
- Backend focused suites: 54/54 passed, including 12 photo tests and the 32-image parity gate.
- Client/backend TypeScript and focused ESLint passed.
- Find render checks 1,609; Places/Create/Profile/Watch checks 100; Share checks 64.
- After native-event correction: client TypeScript/lint, 14 cache tests and 100 Places render checks rerun and passed. Deferred native-event regression now included.

Previously documented broader baseline failures are not fixed by this work:

1. `src/ui/stashPlaces.test.ts` expects the previously removed `StashCategoryCard`. Do not restore Categories merely to satisfy it; removal was approved.
2. `backend/src/content-source/ContentSourceService.test.ts` boundary assertion rejects existing catalog/discovered-table image projection references. Do not erase image behavior to satisfy it.

Earlier broader results: backend 433/434, client 60/61 for the prior photo-integration scope; these are historical run totals, not a claim that the full repository was rerun after the final fix.

Temporary local evidence (may disappear):

- `/private/tmp/mystash-place-session-client.log`
- `/private/tmp/mystash-place-session-backend.log`
- `/private/tmp/mystash-place-session-{render,find,share}.log`
- `/private/tmp/mystash-place-layout-fix-tests.log`
- `/private/tmp/mystash-place-layout-fix-render.log`

Useful commands from repo root:

```sh
./node_modules/.bin/tsc --noEmit
node --import ./backend/node_modules/tsx/dist/loader.mjs --test --test-reporter=spec src/services/placeImageClient.test.ts
node scripts/check-places-ui.cjs
node scripts/check-find-ui.cjs
node scripts/check-share-ui.cjs
```

Backend checks run from `backend/` with its own `node_modules/.bin/tsc --noEmit` and tsx loader. Render adapters/SSR do not verify native decoding, native disk behavior, scrolling memory/GC, gestures or physical-device layouts.

Immediate next acceptance: user reopens the same Find in the refreshed Expo session and confirms both released-event errors are gone. Then follow the user's next requested development task. Remaining photo QA includes relevance of actual venue photos, Google credits/source links, Android/iOS theme/large-font layouts, fast scrolling/tab reuse, eviction/memory pressure, restart/account-switch isolation, offline/reconnect and actual provider billing eligibility. A new APK/build is not authorized by this handoff.

## Working-tree inventory at handoff

The snapshot below was taken **before adding this handoff file**. It contains 87 modified tracked files and 39 untracked files (126 total). The handoff itself adds one more untracked file. No staging or committing was performed.

```text
 M app/(tabs)/create/review.tsx
 M app/(tabs)/search.tsx
 M app/(tabs)/stash.tsx
 M app/_layout.tsx
 M app/settings/index.tsx
 M app/stash/source/[sourceId].tsx
 M backend/docs/SHARE_TO_MYSTASH_V2.md
 M backend/src/catalog/CatalogService.ts
 M backend/src/config/pipelineConfig.ts
 M backend/src/content-source/processing/ContentSourceResolutionService.test.ts
 M backend/src/content-source/processing/ContentSourceResolutionService.ts
 M backend/src/content-source/processing/userAttachPolicy.ts
 M backend/src/domain/types.ts
 M backend/src/pipeline/productLinkPreview.ts
 M backend/src/place/routes.ts
 M backend/src/product-intelligence/domain/types.ts
 M backend/src/product-intelligence/enrichment/MerchantMetadataNormalizer.ts
 M backend/src/product-intelligence/enrichment/TavilyMerchantExtractor.ts
 M backend/src/product-intelligence/enrichment/types.ts
 M backend/src/product-intelligence/index.ts
 M backend/src/product-intelligence/interfaces/ProductSearchProvider.ts
 M backend/src/product-intelligence/jobs/productResolveQueue.ts
 M backend/src/product-intelligence/resolver/ProductResolver.test.ts
 M backend/src/product-intelligence/resolver/ProductResolver.ts
 M backend/src/product-intelligence/resolver/creatorBuyRegression.test.ts
 M backend/src/product-intelligence/search/CandidateShortlister.ts
 M backend/src/product-intelligence/search/PdpRanker.ts
 M backend/src/product-intelligence/search/ProductSearchQueryBuilder.ts
 M backend/src/product-intelligence/search/TavilyEnrichedPdpSearchStrategy.ts
 M backend/src/product-intelligence/search/pdpSearchHints.ts
 M backend/src/product-intelligence/search/productIdentityCompatibility.test.ts
 M backend/src/product-intelligence/search/productIdentityCompatibility.ts
 M backend/src/products/ProductValidator.ts
 M backend/src/prompts/productReasoner.test.ts
 M backend/src/prompts/productReasoner.ts
 M backend/src/providers/reasoner/OpenAiReasonerProvider.ts
 M backend/src/providers/vision/OpenAiVisionProvider.ts
 M backend/src/shopping/productUrlIdentity.test.ts
 M backend/src/shopping/productUrlIdentity.ts
 M backend/src/shopping/storedDestinations.ts
 M backend/src/stages/progressiveExtract.ts
 M backend/src/user-import/find/contract.ts
 M backend/src/user-import/share/assessment.ts
 M backend/src/user-import/share/reviewService.test.ts
 M backend/src/user-import/share/reviewService.ts
 M backend/src/user-import/share/similarity.ts
 M components/chrome/FindOrb.tsx
 M components/collection/CollectionScreen.tsx
 M components/commerce/ProductCard.tsx
 M components/commerce/StashFilterBar.tsx
 M components/commerce/StashSourceRail.tsx
 M components/creator/CreatorProfile.tsx
 M components/find/FindActivity.tsx
 M components/find/FindCaptureActions.tsx
 M components/find/FindDashboard.tsx
 M components/find/FindDetailView.tsx
 M components/find/FindFilterBar.tsx
 M components/find/PrivateFindImage.tsx
 M components/place/PlaceCard.tsx
 M components/place/StashPlacesContent.tsx
 M components/product/ProductPage.tsx
 M components/profile/PersonalProfileHeader.tsx
 M components/settings/SettingsRow.tsx
 M components/settings/SettingsSection.tsx
 M components/ui/ActionButton.tsx
 M components/ui/TactileFilterChip.tsx
 M scripts/check-find-ui.cjs
 M scripts/check-places-ui.cjs
 M scripts/check-share-ui.cjs
 M src/analytics/PersonalizationPrivacyControls.tsx
 M src/analytics/PrivacyControls.tsx
 M src/hooks/useFindHistory.ts
 M src/services/placesApi.ts
 M src/services/reviewResolution.test.ts
 M src/services/reviewResolution.ts
 M src/services/shareReviewApi.ts
 M src/state/findControllers.test.ts
 M src/state/findHistoryController.ts
 M src/theme/tokens.test.ts
 M src/theme/tokens.ts
 M src/ui/findDashboard.ts
 M src/ui/findDetail.ts
 M src/ui/findDetailPresentation.test.ts
 M src/ui/stashFilters.test.ts
 M src/ui/stashPlaces.test.ts
 M src/ui/stashSourceResults.test.ts
 M src/ui/stashSourceResults.ts
?? assets/attribution/google-maps-dark.png
?? assets/attribution/google-maps-white.png
?? backend/docs/FIND_VIDEO_EVIDENCE_IMPROVEMENTS.md
?? backend/docs/PLACES_PHOTO_INTEGRATION.md
?? backend/docs/PLACES_PHOTO_SESSION_REUSE.md
?? backend/src/pipeline/merchantPageEvidence.test.ts
?? backend/src/pipeline/merchantPageEvidence.ts
?? backend/src/place/photos/GooglePlacePhotoProvider.ts
?? backend/src/place/photos/PlacePhotoService.ts
?? backend/src/place/photos/contract.ts
?? backend/src/place/photos/photos.test.ts
?? backend/src/place/photos/routes.ts
?? backend/src/product-intelligence/merchantCountry.test.ts
?? backend/src/product-intelligence/merchantCountry.ts
?? backend/src/product-intelligence/merchantUrlRegression.test.ts
?? backend/src/product-intelligence/resolver/merchantResolution.test.ts
?? backend/src/product-intelligence/resolver/merchantResolutionFixtures.ts
?? backend/src/product-intelligence/resolver/testing/merchantImageBaseline.json
?? backend/src/product-intelligence/verification/denimIdentity.test.ts
?? backend/src/product-intelligence/verification/merchantEvidence.test.ts
?? backend/src/product-intelligence/verification/merchantEvidence.ts
?? backend/src/product-intelligence/verification/merchantIdentity.ts
?? backend/src/stages/findEvidence.test.ts
?? backend/src/stages/findEvidence.ts
?? backend/src/stages/testing/denimFreshResponses.json
?? backend/src/stages/testing/denimRecordings.json
?? backend/src/user-import/share/findMatches.test.ts
?? backend/src/user-import/share/findMatches.ts
?? components/commerce/CardMediaActions.tsx
?? components/find/FindStatusProgress.tsx
?? components/place/PlaceImage.tsx
?? scripts/check-filter-animation.cjs
?? src/services/placeImageClient.test.ts
?? src/services/placeImageClient.ts
?? src/services/placeImageMemory.ts
?? src/services/placeImages.ts
?? src/state/stashSourcesController.test.ts
?? src/state/stashSourcesController.ts
?? src/ui/useVisibleResource.ts
```
