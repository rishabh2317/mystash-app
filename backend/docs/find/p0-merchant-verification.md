# Find v2 merchant verification · 29 December 2026

Base 6bce232 on codex/find-v2-refined. Scope is P0. Gemini request construction, observations parser, Creator Studio and provider budgets are unchanged. No deployment, device session, user import, offer persistence or purchase was part of these backend checks.

## What changed

- V2 routes visual observations through the existing merchant evidence evaluator. Search recovery, resolution and the listing cap now use the same visual qualification. Default v1 retains the strict structured pair rule.
- An independent product page may support a missing model field through an exact, distinctive model phrase on a product destination. The evaluator checks the brand, generation, conflicting identifiers and accessory signals. Structured model names, headings and unambiguous specification rows are additional inputs. Retailer snippets alone cannot qualify.
- Known manufacturer families are lookup hints. The video still needs evidence for its own identity. When a named but unmarked model agrees with the visual description, Find can present an explicitly possible listing. It cannot confirm the extracted item, bind it or supply a confirmed price. Repeated narration across generations is scoped to matching item labels.
- Filter non-commerce pages before reading. Prefer regional storefronts and distinct merchants, reserve capacity for following products and retry when the page fails the visual check. Existing limits remain six pages and six searches per Find, three of each per product.
- Candidate decisions are recorded under `search.visual_candidate` with draft ID, candidate index, state, reason and page-read status. The benchmark includes per-merchant traces. Extraction and progress cache scopes advance together to refined-5.

## Six original Pixel inputs

One metered extraction and resolution pass on each original link used the India market. Subsequent checks reused saved inputs, repeated the changed reconciliation for videos 2 and 6, and exercised the live merchant path with search caches, public page reads and canonical page caches. New paid API calls and database writes were blocked during those checks. Video 2 was rechecked after aligning the unmarked query with the model cache key. Final listing counts are from the merchant checks. Seconds, tokens and gross cost are from the initial metered pass, including its original merchant work. They do not measure the revised pipeline in a single fresh run.

| Video | Route | Seconds | Recorded tokens | Gross USD | Final listing actions |
|---|---|---:|---:|---:|---:|
| 1 Statik | Metadata | 7.09 | 1,723 | 0.00021347 | 3 |
| 2 Headphones | Gemini | 30.98 | 10,939 | 0.01071530 | 5 |
| 3 Koramangala | Speech | 21.22 | 4,633 | 0.01966404 | 0 |
| 4 Roadster | Frames | 69.56 | 21,076 | 0.01595274 | 0 |
| 5 Creator mic | Speech | 24.92 | 5,192 | 0.00058994 | 0 |
| 6 Five microphones | Partial | 47.96 | 12,789 | 0.00542244 | 6 |
| Total | | 201.73 | 56,352 | 0.05255793 | 14 |

All six metered operations had complete price records. The gross estimate excludes local compute and free-tier adjustments. Counts are actions returned by the backend. They do not certify stock, shipping, displayed prices, visual correctness or checkout.

### Results and limits

1. Statik 360 Pro returned Amazon India, Statik and Tanotis.
2. The fresh observations had a Momentum 4 box with conflicting speech, a JLab label, unmarked AirPods Max 2 and a separate Momentum 5 label. The initial pass yielded only two JLab listings. Final checks gave two JLab listings (Amazon India and JLab, graphite), one possible AirPods listing (Amazon India) and two Momentum 5 listings (Amazon India and Sennheiser India, colour unconfirmed). Momentum 4 remained discovery only. None of these five listings established the exact video colour. The earlier three-product observations that originally gave zero also returned five listings, with a Midnight AirPods alternative. No support page qualified.
3. Maven Kitchen resolved. Amwatsuri remained unresolved. Neither returned an official photo.
4. Three overlapping footwear leads remained. The pages did not support a specific product. This was the slowest input.
5. DJI Mic Mini remained discovery only. Speech alone did not establish the generation, and this run missed other microphone leads seen previously.
6. AT2020 returned Amazon India and Flipkart. X1A, LCT 240 Pro and P220 returned Amazon India. B-1 returned VMT. X1A lacked an image. Prior runs disagreed on B-1 versus C-1, so merchant identity alone does not prove the video model.

## Verification

Run the following in backend. The live command requires configured provider credentials and incurs usage. It exercises the merchant path with the same ordered reservation functions as the video worker. The normal comparison remains extraction-only. The place checks above used a separate isolated place repository.

```sh
npm run typecheck
npm run build
npm test
npm run find:worker-check
npm run find:parity
FIND_COMPARE_LIVE=true FINOPS_METERING_ENABLED=true npm run find:compare -- "$PUBLIC_VIDEO_URL" --v2-only --merchants
```

The non-integration backend suite passed 1,659 tests with concurrency three. The worker check passed 20 tests and parity passed 36 cases against a60ef99. The two comparison scripts also passed a separate strict TypeScript check. The deterministic regression cases live in visualMerchant.test.ts and findReconciliation.test.ts. No credentials, private captures or raw receipts are included.
