# Find video P0 evaluation

The branch starts at a60ef99. Both policies run inside the original Find extractor. V1 remains the default. See [worker setup and rollback](video-v2.md). These are cold extraction runs with local workers, staging provider credentials and background cost receipts on 28 December 2026. No user wallet, import, merchant search, Google Places resolution, app rendering or queue wait is included. The comparison CLI uses an isolated first-attempt grant for remote video. In production the durable Find receipt still owns that grant.

## Five public links

All figures show v1 → refined v2. Seconds are wall time. Tokens include uncached input, cached input once and output including reported reasoning. Costs are gross provider USD at ledger prices, excluding infrastructure. All selected receipts were priced.

| Video | First evidence (s) | Total (s) | Tokens | USD | Provider attempts |
|---|---:|---:|---:|---:|---:|
| [Three watches](https://www.youtube.com/watch?v=-Q8nCuH1UHo) | 8.81 → 8.46 | 65.64 → 18.15 | 19,213 → 10,562 | .034906 → .003156 | 27 → 2 |
| [Earbuds comparison](https://www.youtube.com/watch?v=UzXUUJ0ydQk) | 7.63 → 8.25 | 7.69 → 8.39 | 2,596 → 2,682 | .000604 → .000615 | 1 → 1 |
| [Captioned restaurants](https://www.instagram.com/reel/DUpw5-cgdOn/) | 7.30 → 6.68 | 38.63 → 6.86 | 17,577 → 2,505 | .033057 → .000316 | 27 → 1 |
| [Spoken date-night list](https://www.instagram.com/reel/DhUlhwQBp33/) | 34.70 → 17.60 | 55.78 → 41.70 | 19,658 → 14,236 | .035747 → .006987 | 28 → 8 |
| [Flagship earbuds](https://www.youtube.com/watch?v=DMN9pgLMYuk) | 9.42 → 6.60 | 9.48 → 6.76 | 3,113 → 2,770 | .000731 → .000527 | 1 → 1 |
| Total | 67.87 → 47.58 | 177.21 → 81.84 | 62,157 → 32,755 | .105046 → .011600 | 84 → 13 |

Each link ran in both modes. For watches and the spoken reel the table uses subsequent v2-only checks after fixes. Repeated requests can benefit from upstream caching. The first paired v2 watch pass took 17.97 s at $0.004644 with two extra generic rows. An intermediate repeat exposed incomplete pricing for Gemini cached media. The final run used the existing cached rate and recorded the original modalities separately. The first spoken pass took 45.20 s at $0.010540 with two duplicates and a declined deep pass. An intermediate retry used 10 frames and 64.53 s. The final run used five frames and three OCR checks. These are small-sample observations with variable upstream responses. They do not establish population accuracy, p95 latency, or a guaranteed reduction in spending.

1. V1 found G-Shock, 200m diver and a display box. V2 used a 112-second Gemini clip and returned G-Shock, 200m diver and dress watch. All three remain descriptive until merchant identity is established. No exact reference numbers were established.
2. Both returned OnePlus Buds 4, Realme Buds Air 8 Pro and Sony WF-C710N. Both stopped after text. The v2 run was 0.70 s slower.
3. Both extracted Beige, Tropika and Gnome. V2 stopped after text and the pin-aware gate now lets Beige reach place resolution. No branch verification was attempted.
4. V1 returned a shirt, a lamp and a top, with no places. V2 returned five search leads and no incidental products. Whisper produced Sita 11, J.Sans, Kuchina, Malah Kitchen and Dalian Dalah. Only Kuchina had OCR corroboration in this run. Sita 11 is a likely transcription error for Circa 11. Keep these unverified. Require independent location and identity evidence before accepting a branch.
5. Both returned Google Pixel Buds 2a, Samsung Galaxy Buds3 FE and OnePlus Buds Pro 3 from text. No video call was necessary.

## Public data checks

Run [the benchmark script](../../scripts/findOpenDataBenchmark.py) from a scratch directory with argument `icecat` for anonymous access, `download` for the [Overture DuckDB export](https://docs.overturemaps.org/getting-data/duckdb/) or `overture` for a repeat query against the saved regional file. The download uses DuckDB 1.4.4 with httpfs. The data file stays outside the repository.

- **Open Icecat** returned HTTP 400 on all six anonymous earbud probes, each requiring a username. Response times were 491–570 ms. No account was used. Coverage, image access and specification quality remain unknown. The probes used marketing names where a manufacturer part number was unavailable. A future [registered catalog evaluation](https://iceclog.com/faq-for-icecat-product-content-users/) should use confirmed GTIN or brand plus MPN.
- **Overture Places** release 2026-12-16.0 returned 221,950 records in 87.60 seconds for the Bengaluru bounding box. 212,895 had an address field and 103,013 a website. Local name-prefix scans took 48–69 ms. Beige returned four records, Tropika five including a furniture business, Gnome two and Circa 11 three with differing addresses. The five raw speech spellings returned zero literal prefix hits. Overture is useful for generating candidates. No verified identity or photo rights follow from a name hit.
- **Existing sources** should remain first. Use canonical records, trusted manufacturer and merchant structured data, GTIN and MPN for product specifications. Preserve the existing place identity checks, Google Places, authorized official images and attributable Wikimedia assets. Cloud Vision supplies image text and logo evidence. It does not resolve branch identity. Keep all external image provenance and applicable usage rules.
- **Other datasets** stay outside the live request path. The local WDC matching sample had 4,398 pairs, 4,687 offers and no usable photo URLs. Use it for evaluating matching. Consider regional OpenStreetMap data for geography, Wikidata for aliases and landmarks and Open Food Facts for barcode-specific food data in a separate evaluation. Partner feeds can supply approved catalog assets. None of those imports or new provider integrations are part of P0.

## Release gate

Run the worker image smoke test, the readiness command and a staging canary through merchant and place resolution before changing the default. In particular check the spoken venue names against the actual reel and verify that ambiguous leads remain searchable. The local CPU transcription path ran with the multilingual tiny model. The optional Docker stage was not built because the local daemon was unavailable.
