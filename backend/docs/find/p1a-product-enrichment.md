# Find v2 product enrichment

Base branch commit `9f49fa1`. The scope is product resolution after extraction. The original Gemini path, Creator Studio, offers, discovery cards and place lookup remain in place. No P1-B changes.

## Data flow

1. Use the existing catalog and preview caches, then the same ranked merchant pages. For a v2 consumer job, keep up to 16 bounded, scalar Product schema specifications. Ignore ambiguous documents. Keep the selected Amazon image from the existing landingImage parser when it supplied the main image. A recommendation image cannot supply this fallback.
2. Require a usable PAGE_VERIFIED read for the selected merchant. Reject alternative colours, unconfirmed variants, lookup-only guesses and private image jobs for supplemental data. Check explicit product codes with every digit and suffix intact. GTIN zero padding is comparable only with valid check digits. An SKU is local to the merchant. No conversion of model names or SKUs into manufacturer part numbers.
3. Fill gaps in image and specifications. Preserve existing stronger values. Existing host policy controls third-party representative images. Save provider, field and identifier provenance in discovered product metadata. Do not use a catalog lookup to set a price, create an offer, change the destination or confirm a tentative match.
4. Keep existing discovered-product identities. On reuse, fill missing fields only for the same active merchant URL, refusing conflicting identifiers. Compare updated_at during the write. A concurrent winner is reread. No separate product table or background queue.

## Optional providers

The local merchant recovery path needs no credentials. The following switches belong on the worker only.

| Setting | Effect |
| --- | --- |
| FIND_ICECAT_USERNAME | Registered shop name enables [Icecat JSON](https://iceclog.com/manual-for-icecat-json-product-requests/) for products with verified brand and valid GTIN or MPN. Demo account responses are rejected. |
| FIND_ICECAT_API_TOKEN | Optional server header. Keep in the secret store. |
| FIND_ICECAT_LICENSED_IMAGES | Default off. Enable only after confirming rights to redistribute the applicable catalog images and applying the product-thumbnails migration. |
| FIND_ICECAT_CONTENT_TOKEN | Optional header on the licensed catalog request. Never forwarded to the image host. |
| FIND_OPEN_FOOD_FACTS | Default off. Set to true for [Open Food Facts](https://openfoodfacts.github.io/openfoodfacts-server/api/) food barcode and brand corroboration. No database text or photos copied. |
| FIND_REUSABLE_PRODUCT_IMAGE_HOSTS | Existing approved exact hosts for reusable images. No new global host permissions. |

The optional Icecat image path accepts only bounded static images from images.icecat.biz. Reuse the existing still-image codec, strip metadata, store a content-addressed JPEG under the configured project and keep the owned URL. The migration creates a public-read bucket with restricted writes. Private uploads and signed capabilities remain excluded. Disabling a provider stops future reads. It does not remove previously published objects.

Each Find permits at most two optional provider admissions across the entire batch, separate from paid search and page budgets. Redis admission is shared across workers, one request per source per 1.1 seconds. No queueing or retries. A concurrent cold miss can continue with merchant information only. Cache validated results for 24 hours, misses for 10 minutes and incomplete licensed photo hits for 15 minutes. Skip remote enrichment if Redis is unavailable. Request deadlines respect the remaining product budget. Metadata reads cap at 850,000 bytes and image reads at 3,000,000 bytes.

Inspect operation counters prefixed with find_icecat_ and find_openfoodfacts_ for latency in milliseconds, requests, misses, cache hits, skips and errors. Additional counters include find_public_product_bytes, find_product_photo_recovered and find_product_spec_recovered. No new model or token usage. Network, CPU and storage can still incur infrastructure costs.

## Public benchmark

Run `node --import tsx scripts/findProductBenchmark.ts` from backend. Public samples only, no storage writes. Measurements are individual requests.

| Sample | Time | Result |
| --- | ---: | --- |
| Icecat demo Dell GTIN 5397184119709 | 864 ms | ID 56195846, 16 retained specs, image reference |
| Icecat demo Dell MPN 5587-9709 | 545 ms | Same ID, 16 retained specs, image reference |
| Open Food Facts 3017620422003 | 612 ms | Barcode and brand corroborated |

These checks establish parser compatibility for two products. They do not measure authenticated catalog coverage or confirm image rights. The local image test uses generated pixels, the real codec and a storage double.

## Merchant replay

Reused the six recorded Pixel extraction outputs with the existing findMerchantReplay harness and v2 budget. Only allowlisted GETs to merchant pages and catalog reads were allowed. No new video inference, external catalog credentials, paid searches, or live writes. Times measure replay of the product stage only. A photo means a URL was available to the resolver. It does not establish successful device rendering. The places-only case intentionally had no product work.

| Case | P0 photos | P1-A photos | Merchant actions in both | P0 ms | P1-A ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 Statik | 1 | 1 | 3 | 2652 | 3394 |
| 2 Headphones | 3 | 3 | 5 | 7674 | 7485 |
| 3 Places | 0 | 0 | 0 | 1 | 1 |
| 4 Roadster | 0 | 0 | 0 | 4793 | 3388 |
| 5 DJI Mic Mini | 0 | 0 | 0 | 0 | 0 |
| 6 Microphones | 4 | 5 | 6 | 10672 | 9845 |

All per-row offer arrays, including qualification labels, matched the saved P0 run. The selected Amazon photo for the sE X1 A microphone now survives the separate metadata score filter. Momentum 4, three ambiguous Roadster rows and the DJI lead still lack a photo. Discovery stays available. The existing explicit retry for a bound product without an image is unchanged. Timing differences include live merchant variance. Do not infer a speedup from one run.

Regression checks from backend use `npm run typecheck`, `npm run build`, the non-integration Node test suite with concurrency three, `npm run find:worker-check` and `npm run find:parity`. The focused checks are productFacts.test.ts, merchantUrlRegression.test.ts, visualMerchant.test.ts and DiscoveredProductService.test.ts.
