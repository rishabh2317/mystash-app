# Creator Studio rollout

On PostgreSQL 15 or later apply `20261224130000_creator_affiliate.sql` then `20261224150000_creator_recovery.sql` from supabase/migrations before deploying the backend and client. Test on a staging database with the existing Supabase policies first. Keep the additive schema in place if rolling the client back. Older clients require video and cannot reliably display product-only publications.

Studio uses the existing manual ingest and append endpoints, MerchantEnrichmentService, previewProductLink, canonical_products, Product Intelligence, CollectionService and publication lease. A draft can be saved without a video. Studio publication requires a YouTube video or Instagram Reel. A supported primary video allows Watch eligibility subject to the existing moderation and visibility rules. The success screen shares the public collection URL.

The original link is captured in creator_product_links during draft insertion. The shopping handler resolves the destination against the published collection, owner and product tag. Creator attribution applies to that destination. Alternative catalog offers and external merchant payouts are separate. Keep credentials out of product links. Unknown tracker parameters and opaque short links can prevent cache reuse across creators.

Creator preview defaults to cached metadata and bounded HTML reads. Set STUDIO_REDIS_URL for shared rate limits and merchant cooldowns across workers. Without Redis the limits apply per process. With STUDIO_REDIS_URL configured, a shared lease also coalesces cold previews across workers. Redis retains the result for eight seconds. CREATOR_AI_FALLBACK defaults off. Enabling it allows the existing paid fallback for eligible query-free URLs. It cannot guarantee extraction on blocked or script-only pages.

## Recovery and operating costs

- Studio shares the manual preview and draft builder for creation and append. Matching uses merchant IDs and preserves variant query parameters. Exact verified products are reused. Edits are unverified and draft-specific. Canonical merchant data stays separate.
- Unfinished cards preserve the destination and require a title before inclusion. The creator can upload a public JPEG to the creator-products bucket. Price is optional. Gone, invalid or private destinations require a different link. A stale merchant snapshot can supply identity for up to 30 days, with its price suppressed.
- Keep PRODUCT_INTELLIGENCE_ENABLED enabled. For background recovery configure the existing REDIS_URL and product-resolve worker as well as STUDIO_REDIS_URL. Limited, timed-out, transient and stale cards get up to three delayed attempts. HTTP 403 goes to manual completion. Saved edits and finalized collections are guarded by the publication lease.
- Optional inline rendering requires the backend optional dependency playwright-core, a sandbox-capable Chrome installation at STUDIO_CHROME_PATH and an exact comma-separated STUDIO_RENDER_HOSTS list of authorized stores. The browser runs offline on successful HTML only. External scripts, APIs and challenges are excluded. Leave the list empty on small workers.
- Enable FINOPS_METERING_ENABLED and run `npm run studio:dashboard` in backend with service credentials for daily success, quality, failures, latency and operation spend. Spend covers the whole operation and depends on configured tariffs. The 100-point completeness score awards 50 for name, 30 for image and 20 for price. It does not measure correctness.
- Run `npm run studio:merchants` for six public samples or `npm run studio:merchants -- /path/to/links.txt` with one authorized public link per line. STUDIO_MIN_IDENTIFIED sets a regression floor. Use untagged URLs, and respect merchant rate limits.

## Verification

- In backend run `node --import ./node_modules/tsx/dist/loader.mjs --test src/pipeline/creatorLinks.test.ts` for deterministic cache, concurrency and retry checks. Run `node --import ./node_modules/tsx/dist/loader.mjs scripts/creatorMerchantCheck.cjs` for a cold, no-write public merchant sample.
- Use backend/tests/creatorAffiliate.sql on a disposable fixture database only. Check publication retries, owner isolation, unpublication, and both Watch and profile-only cases.
- In staging, add two tagged URLs with different owners, resume a draft, deselect and reselect products, verify that publication without video is blocked, then publish with a video. Verify profile visibility, Watch eligibility, sharing, redirect parameters, and removal after unpublish. Check a legacy video draft and consumer Find separately.

## Sharing a published collection

Deploy the Public Stash image from the repository root using `Dockerfile.public-stash`. Keep `PUBLIC_STASH_ENABLED=true` for the shared sign-in callback. The web page and JSON endpoints use existing collection, catalog, engagement and affiliate services. The existing creator affiliate migration must already be installed.

1. Verify a published collection at `https://mystash.in/collection/<uuid>` while signed out. Check its preview, Save sign-in return, and an approved test merchant destination. Unpublish it and verify that the stale Buy button and fresh page both fail. Branded paths `/@handle/collection/<uuid>` and `/@handle/stash/<uuid>` redirect only after owner validation.
2. Verify the signing certificates in `MYSTASH_ANDROID_APP_LINK_FINGERPRINTS` and the Apple team in `MYSTASH_APPLE_TEAM_ID`. Test both association documents, a fresh signed build with `MYSTASH_APP_LINKS_ENABLED=true`, and a browser without the app. Expo Go cannot verify production app links.
3. After web verification, set `EXPO_PUBLIC_COLLECTION_SHARING_ENABLED=true` when bundling the native app. Test Watch, Reel, Studio and detail sharing. To roll back new shares, unset this flag and ship the updated bundle. Existing HTTPS links keep working. Only use `PUBLIC_COLLECTIONS_ENABLED=false` to take the public collection pages and their outbound endpoint offline.
4. Verify collection views and shares in Engagement, including the web copy surface. A share sheet action cannot establish delivery. Check consented product events and server-resolved destinations separately. Merchant redirects do not establish sales or commissions.
