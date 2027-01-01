# Find P0 product photo recovery

The comparison used the source archive at `a60ef994962d74c5800ccc578915c82b5e91b04c` for original v1 and the working tree based on `64718bc` for v2. The Pixel selector switches policy within a shared runtime, so it cannot by itself reproduce the old backend. The local staging API and worker passed the both-version preflight on build `ecb1ce424044a23db1a44d9a2af981dc`.

## What changed

- The initial worker and offer retries select the same version for an explicitly versioned video. An ordinary source still follows the existing rollout policy.
- V2 examines at most eight assets within the selected Product schema node. It skips unsafe candidates. A fresh merchant page can supply a display photo through its verified offer even after initial resolution. No additional merchant requests were added.
- Find detail, source results and private Stash reuse the owner-authorized projection. A single optional, time-bounded batch selects current ready offers for eligible missing cards in the selected country. It checks visibility, expiry, exact verification, variant and URL. Stored and bound photos take precedence. No new match, save, affiliate link or offer is inferred from an image.
- Model lookup covers the full 32-product v2 cap and handles additional dash aliases. Oversubscribed batches prioritize missing images and distinct models within each evidence tier. The six-search and six-page budgets remain.
- No approved reusable host list was found. The original also required approval. Similar catalog and merchant illustrations remain restricted. Icecat licensed imagery remains off. Neither search thumbnails nor private uploads can populate the new exact-offer field.

## Observations

| Input | Archived v1 replay | V2 replay with verified page photo | Existing Pixel Find after repair |
| --- | --- | --- | --- |
| YouTube, 5 watches under ₹10,000 | 0/3 in 60.0 s | 0/5 in 26.6 s | 0/5, searchable descriptions |
| YouTube, 10 affordable watches | 0/3 in 16.8 s | 2/10 in 22.9 s | 2/10, Timex Expedition Tonneau and Alba Automatic |
| Instagram, 5 beautiful watches | Failed twice on numeric price | 2/11 in 74.4 s | 1/11, Boderry Voyager |

The live replays used isolated background operations and normal provider metering. They bypassed the video extraction cache and could reuse merchant caches. They ran extraction, product mapping, merchant resolution and model photo lookup without app admission or Stash fan-out. Timings are per run and exclude app rendering. The original Instagram mapper failed at `product.price?.trim()`. The current mapper already accepts finite numeric prices. There is no valid original Instagram photo denominator.

Pixel checks used the three existing v2 imports. The Alba repair required the same active verified Flipkart offer, title and image fetch. Only the missing image and matching photo evidence were filled in staging. The private Stash API and Pixel grid showed Alba after repair. The new Instagram replay also returned a Timex photo. It was not copied to the old import. Two low-confidence images on the first Short were excluded. This sample does not establish universal recovery or prove historical regression rates.

## Regression checks

Run from backend with the project dependencies installed.

```sh
node_modules/.bin/tsc --noEmit
node --import tsx --test --test-concurrency=4 src/product-observation/*.test.ts src/product-intelligence/enrichment/*.test.ts src/product-intelligence/search/*.test.ts src/content-source/processing/*.test.ts src/user-import/find/*.test.ts src/stages/findEfficiency.test.ts src/pipeline/merchantPageEvidence.test.ts
```
