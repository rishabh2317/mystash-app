# Product intelligence and private media implementation

Local development implementation, 27 November 2026. No remote migration, deployment, APK build, provider benchmark, media purge or historical backfill was performed.

## Product facts and identity

`product-observation/contract.ts` defines the versioned observation carried in the existing hypothesis evidence JSON. The existing top-level name, brand, model and category remain the normalized product identity. The observation retains exact visible name, product type, subcategory, product line, identifiers, identification completeness and up to 24 structured attributes. Each attribute retains its source, frame citation, identity/descriptive scope and normalized mass/volume quantity when applicable. Possible user interests remain outside observed product facts.

The existing Vision and Reasoner calls supply this contract; there is no new agent or additional model stage. The server validates text claims against acquired text and visual claims against the actual frame and Vision fact. Validation, hypothesis mapping and resolution preserve the envelope. Direct merchant-link extraction maps independent page facts into the same envelope. Generic category-specific Vision extensions survive parsing. Shopping queries use approved identity attribute types rather than arbitrary private extension values.

Known quantity units compare in grams or millilitres without conflating volume and mass. Explicit conflicting or unsupported identity attributes prevent exact attachment. Attributes can establish facts from fetched page properties or literal page title evidence; an unknown flavour does not become an exact flavour match. This remains conservative when pages omit distinguishing specifications.

## Merchant discovery and shopping

`merchantCapabilities.ts` describes merchant countries, product families, product route shapes and location dependence. It contains merchant capabilities, never special cases for individual products or brands. Routing tokens in Blinkit/Instamart URLs no longer act as competing brands. Unrecognized product types retain generic official/Amazon discovery rather than being forced into fashion.

Consumer discovery shortlists at most three page reads, including a direct seed. All shortlisted merchants receive independent page treatment. Consumer page extraction uses stored cache/HTML facts and does not escalate to Tavily/GPT fallback. Creator/manual behavior remains separate. A fetched Product schema can establish identity without a price or image; missing commerce facts remain missing.

Exact merchant offers, independently qualified listing actions, and broad storefront/Google discovery are separate outcomes. A listing action says to check variant and delivery; it asserts neither exact SKU, stock nor price. Its URL is requalified by an authenticated server operation, never accepted from a client. The shared fallback helper is used by Product Pages and redirects; explicit invalid offer selections still fail. Existing affiliate and regional URL handling remain authoritative.

Private captured hypotheses are never promoted as public catalog evidence. Only independently acquired merchant identity can become a shared product. Unresolved private findings can be explicitly saved without inventing a catalog SKU. Their owner-only snapshots survive hiding the original Find, have separate image authorization, and contribute to Find saved counts. Public Stash cannot publish these private findings.

## Images and lifecycle

The existing JPEG normalization is retained: metadata stripped, bounded input dimensions, normalized master and a maximum 480-pixel preview, no upscaling. Merchant images remain external URLs; this change does not copy them into Storage. Public image policy continues to reject private uploads/source frames. Google photo attribution and automatic loading remain; persistent/session reuse is denied unless explicitly permitted by configuration.

New consumer frame evidence stores `asset:<uuid>` instead of an expiring signed URL. A media registry records durable bucket/key, byte size, digest, role, revision and source ownership. Frame keys include the byte digest. Repeated registration of an identical object is safe; a different digest cannot replace a registry identity. There is no cross-account hash deduplication or data backfill.

Authenticated image routes authorize the current Find or saved snapshot, download from private Storage, and revalidate after I/O. They return no-store JPEG bytes; no signed URL is persisted in the UI. Long-term saved previews have explicit pins. The existing full-image deletion path preserves a thumbnail needed by an active saved finding, and a removed finding releases its pins. A retry control can recover transient private image failures.

`product_media_retention_preview()` is a dry-run candidate query only. It retains missing/inconsistent progress, active work, retry/capability dependencies and referenced assets, and requires seven terminal days before eligibility. It deliberately does not release source evidence automatically or delete any objects. Automatic retirement/garbage collection needs a separately reviewed dependency-release policy and operational rollout; no storage reclamation is claimed. Legacy creator-review evidence outside the consumer import work scope still uses its existing seven-day signed URLs; it is not migrated by this change.

## Request and latency bounds

Per consumer product resolution attempt: at most four uncached search admissions and three page-enrichment admissions, with a 45-second admission window. The ordinary strategy uses one initial search and at most two capability searches; the fourth slot bounds resolver fallback. Search and page timeouts are clipped to remaining admission time. Cache hits avoid provider search calls. Negative search responses expire within one hour; positive results retain the configured TTL. The new atomic response cache avoids delete/insert races and caches empty responses. Private image queries bypass shared search caching.

The admission window is not an end-to-end worker SLA: redirects, local parsing, database work, provider backoff, earlier extraction and later leased job retries are separate. For N attempted products and A leased attempts, search cost is bounded by `4*N*A*configured_search_unit_price`; page network traffic by `3*N*A*bounded_page_response_bytes`, excluding existing redirect behavior. No new AI stage is added. Consumer merchant fallback AI calls become zero. Existing AI retries now have one owner: SDK retries are disabled and the explicit wrapper permits three attempts, instead of multiplying SDK retries by six wrapper attempts.

An uncached private preview request adds one Storage download and two authorization RPCs. It intentionally avoids persistent private-device caching. Automatic Google photos retain their existing per-request provider charges; this work introduces no photo withholding quota. Actual provider latency, billed spend, egress and future savings were not benchmarked in this local task.

## Migration and rollout prerequisites

Apply `20261127120000_product_observations_media.sql` after the repository's preceding migrations. It adds observation validation, canonical cached page evidence, the atomic search response cache, private finding snapshots, media assets/references and service-only RPCs; replaces Find projections; and adds a service-only Product Observation schema readiness marker at version 1. No existing data is rewritten or deleted. Deploy backend and database changes together; clients require the new backend routes. PostgreSQL RLS/grants keep new relations and projections inaccessible to anon/authenticated direct access. Continue using the configured service role only on the backend.

Before a later deployment, run the migration against the complete target migration chain, verify service-role grants and Product Observation schema version 1, confirm FFmpeg/FFprobe availability, and exercise real authenticated camera/video saves, hidden-Find preview retention, unpublish/privacy revocation, external merchant redirects and automatic Place photos on the device. Check actual merchant blocking, location-dependent delivery and Google usage against configured provider limits. No new paid provider, plan or API credential is required.

## Local verification

Run both TypeScript projects; `node backend/scripts/testProductObservationRelease.cjs`; `python3 backend/scripts/productObservationSqlScratch.py`; and the integrated scratch check:

```sh
python3 -c 'import sys; sys.path.insert(0,"backend/scripts"); from findFoundationsSqlScratch import main; main(verify_queries=True,verify_images=True,verify_observations=True)'
```

Scratch databases are disposable local Unix-socket PostgreSQL clusters. These commands do not connect to linked Supabase or perform live paid discovery. The broad runner intentionally excludes opt-in remote integration tests and legacy pipeline tests. Provider-blocked pages, real-world recognition accuracy, device rendering and production-shaped deployment require subsequent validation.
