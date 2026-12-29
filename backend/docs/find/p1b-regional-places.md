# Find v2 regional place lookup

Built on P1-A commit `0885482`. No Gemini changes, extra AI calls, database migrations or new hosted services. Both optional capabilities default off.

## Routing and safeguards

The existing resolver keeps specificity filtering, resolved hypotheses and verified Google cache hits first. For v2, a local read-only SQLite index can answer before Google Text Search. Candidates still pass the shared identity and branch checks. The original mention and spelling remain on the hypothesis. Canonical records use the source's provider and identifier. A place saved under different provider IDs can still require cross-provider reconciliation. This change never merges existing places by approximate name.

The bank of candidates is bounded to 25 rows per lookup. Saturation, multiple matches, chain names, weak geography, conflicting address numbers or categories and Overture confidence below 0.75 defer to the existing provider. City plus a distinct locality or a numbered street is required. The city comparison uses existing aliases such as Bangalore and Bengaluru. Possessive spelling is folded for lookup. An approximate match requires a phonetic hit, one character edit at most, unchanged digits and an independently matching full numbered address. The phonetic key targets Latin-script names. Other scripts still participate in exact matching.

A missing index falls through. On index failure the worker backs off for one minute. Existing Google failure and discovery behavior remains. No regional IDs are sent to the Google photo provider. Operation counters include find_place_index_exact, find_place_index_phonetic, find_place_index_miss, find_place_index_error, find_place_index_ms and find_place_google_fallback. The last counter measures handoffs, not billed calls.

## Offline build

Use the backend directory with Node 22.18 or a compatible release that provides node:sqlite. An offline build accepts newline-delimited Overture Places records or OSM GeoJSONSeq point features. Use regional extracts from known releases, retain provenance and review the [Overture source notices](https://docs.overturemaps.org/attribution/) and [OpenStreetMap attribution and distribution terms](https://www.openstreetmap.org/copyright) before deployment. Do not mix data whose redistribution conditions are incompatible.

- Overture rows need id, name or names.primary, lon, lat, city and confidence. Include category, locality, region, country, address and operating_status when available. Native point coordinates, categories.primary and addresses[0] are supported. The earlier findOpenDataBenchmark.py extract omits several fields and is suitable for evaluation only.
- OSM node features need a node/N identifier, name, address city, point geometry and a supported venue tag. Include addr:suburb, addr:street, addr:housenumber and country where possible. Polygons and relations need upstream conversion and are excluded by the node-only importer. No live geocoder is queried.

For the earlier Parquet benchmark, convert and build locally with DuckDB installed in the data preparation environment.

```sh
python3 -c "import duckdb; duckdb.sql(\"COPY (SELECT * FROM 'blr.parquet') TO 'blr.ndjson' (FORMAT JSON)\")"
node --import tsx scripts/buildRegionalPlaces.ts blr.sqlite < blr.ndjson
```

Use a new output name for each release. Successful builds rename the partial file. Mount the completed database on local worker storage, set FIND_REGIONAL_PLACE_INDEX to its absolute path and restart the worker. Avoid network mounts because SQLite lookups are synchronous. Replace the snapshot periodically. Unset the variable and restart to roll back future lookups. No dataset or credentials are checked in.

## Photos

Set FIND_WIKIDATA_PHOTOS=true on the API and worker alongside the existing public-place-image and metering configuration to enable the optional fallback. It uses the shared public venue photo service. For an exact, unique Wikipedia article within 100 metres without a page image, query the linked [Wikidata item](https://www.wikidata.org/wiki/Wikidata:Data_access) for P18. Reject ambiguous, deprecated or unrelated files. Commons still supplies licensing and author metadata through the existing validation, thumbnail and cache path. No lead names are sent to Wikidata. The switch applies to the shared canonical photo service. It is independent of video version.

## Local evidence

The Bengaluru benchmark processed 221,950 rows and indexed 221,759, using approximately 136 MiB. The six saved Pixel summaries contained place context only on case three. With those saved names, localities and cities, Maven’s Kitchen matched Maven Kitchen in Ejipura through Overture. Amwatsuri reached the stubbed Google fallback and remained a lead. Median time for the two warm local lookups together was 0.046 ms and p95 was 0.059 ms over 1,000 iterations. These are in-process timings for two inputs. They exclude video extraction, storage, network and UI latency. Extra category or region evidence absent from the summaries can cause additional abstentions in a live run.

OSM import used a synthetic node. Wikidata, Commons and Google fallback tests used controlled responses. No live Pixel, production data distribution, credentialed testing or deployment is implied.
