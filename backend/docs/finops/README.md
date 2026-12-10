# Find/Create shadow cost instrumentation

The migration and backend change prepare metering. They do not generate requests, apply a migration to a hosted database, manage user balances or change provider selection.

## Benchmark setup (for an approved future run)

1. Apply the migration to the designated benchmark database. Set `FINOPS_METERING_ENABLED=true` on every participating API and worker. Keep it unset for normal uninstrumented development. Admission triggers capture new imports/ingests once the migration is installed. Worker fallback admission also supports work created before installation.
2. Use a separate `FINOPS_BILLING_SCOPE` for each distinct billing project/account bundle. The seeded `default` scope uses the verified India Maps tariff and standard provider prices effective 8 December 2026. Additional scopes or models require effective-dated prices. Known provider usage with a missing tariff is incomplete. Snapshot model IDs with a date suffix use the corresponding alias tariff.
3. Register each admitted operation ID in `finops_benchmark_members(run_id,arm,operation_id)` using the operator role. Find uses the import UUID. Automatic Create uses the ingest UUID. Append, publish and fresh AI Review have separate action IDs. Link to the authenticated ingest where available. AI Review is currently a product presentation endpoint and can have no Creator or user attribution. Do not infer ownership. Keep the ordinary Find cohort separate from presentation, Create and deliberate fault runs.
4. Prefer 150 baseline Finds (45 YouTube, 35 Instagram, 40 images, 30 webpages). Use distinct operations for independent observations. A delivery replay of an existing import does not add another Find to this denominator. Wait for child jobs, late receipts and terminal memberships; only then set the manifest row's `closed_at`. A pending dispatch is a possible vendor liability even if the worker died before sending. Unknown expense has no reliable numeric ceiling in this observation-only phase.
5. Load finalized monthly exports into `finops_billing_lines`, normalizing vendor quantities to the application's per-request/feature/token units. Use stable line keys, original currency and credits-adjusted net expense. Reconcile against *all* project traffic. Compare the whole-period reference below separately from monthly exports.
6. Run the read-only report with an operator connection to the benchmark database:

       psql -X -v ON_ERROR_STOP=1 -v run_id=<uuid> -v arm=current \
         -v billing_scope=default -v billing_month=2026-12-01 -v currency=INR \
         -f backend/docs/finops/benchmark.sql

## Interpreting results

Provider expenses sum disjoint token categories, feature units and actual search/extract units. Diagnostic counters such as reasoning tokens are subsets. Non-successful HTTP responses and ambiguous timeouts stay unresolved until independently reconciled. Long-context or unrecognized model usage needs tariff review. Account invoices and individual attempt estimates are separate. A known zero invoice amount is meaningful. An absent export is null.

Worker spans report elapsed time, cumulative process CPU sampled over the span and end-of-span process RSS. Concurrent spans can overlap. Treat those process samples as diagnostics, never sum them as per-job CPU. Frame file bytes and downloaded media file sizes are observed sizes, not all network traffic or byte-days. Resource counters include normalized image sizes, frame storage, merchant response bytes, media subprocess elapsed time and Supabase request activity. Add invoice-backed infrastructure allocations with an explicit basis in `finops_infra_allocations`. Missing allocation amounts remain null.

September–December 2026 account baseline: 202 Text Search Pro India units, 189 Details Photos India units, 189 Details Essentials IDs Only India units, 281 logo units and 283 OCR units. Each export line billed ₹0. At first paid-tier replacement rates the corresponding amounts are US$1.9392, $0.3969, $0, $0.4215 and $0.4245 (total $3.1821). No historical operation attribution or monthly split is assumed.

The SQL scratch test creates and removes a private Unix-socket PostgreSQL cluster using synthetic fixtures. Run `python3 backend/scripts/finopsSqlScratch.py` from the repository root. Unit tests use injected stores and stubbed transports.

### Find quality baseline

`find-quality-cohort.json` contains the four audited YouTube inputs. The full
150-input cohort and human annotations are pending. The audit scenarios describe
historical behavior and must not be used as reference answers. Use opaque fixture
references for private inputs. Keep raw captures and private notes outside Git.

For each case a reviewer records the requested branch, intended target (or tie),
expected distinct products and places, visible identifiers or exact variant,
venue branch, acceptable image sources, and useful destinations. Empty expected
sets are valid after review. Freeze the manifest revision before running either
arm. Compare cold and reusable evidence under matched conditions, retaining the
operation UUID for each case and arm. Keep exact images, source previews,
representative images and artwork in separate counts. A placeholder alone does
not count as recovered venue photography.

The separate direct-video benchmark runs one public YouTube ID per invocation of
`tsx scripts/benchmarkYoutubeVideo.ts RUN_UUID VIDEO_ID` from backend. It requires
`FIND_GEMINI_VIDEO_BENCHMARK=true`, an explicitly approved
`FIND_GEMINI_VIDEO_MODEL`, and enabled FinOps metering. It samples the first
minute, so score expected targets within that window separately. The run and
video pair admits at most one dispatch. Reconcile interrupted receipts before
starting a new run. Modality-specific input units need verified effective-dated
tariffs before interpreting gross cost. Review the output as model predictions.

`FIND_SCOPED_BRANCHES_ENABLED` controls worker branch selection. Private delivery honors the accepted intent independently. `FIND_PUBLIC_PLACE_IMAGES` controls Wikimedia lookups and
also requires FinOps metering and a client that requests licensed public images. Set it to false to disable public lookup. Older clients continue to receive Google-compatible resources.

The Find worker tries one direct Gemini call when an eligible public YouTube Find needs visuals. The existing download and frame pipeline runs if the call fails or supplies no usable candidate.
Apply `20261208200000_find_youtube_video.sql` before setting
`FIND_GEMINI_YOUTUBE_FALLBACK=true` on workers with an approved `GEMINI_API_KEY` and
`FINOPS_METERING_ENABLED=true`. The switch defaults off. The worker samples the
first 60 seconds at 1 fps with a 30-second Gemini deadline and a 2,048-token output
cap. Review `gemini/direct_youtube_clip` events under the owning Find. A replay
produces a local receipt event. An interrupted dispatch can leave usage unknown.
Workers retain the existing metadata and retry policy. An ambiguous download or
Gemini dispatch is never repeated for that Find while this route is enabled.

The optional local visual pass requires `FIND_VISUAL_RECOVERY=true` and metering.
An active Find worker may claim it once per video after a recorded merchant
identity rejection. The late pass reuses the normal frame limits. It never opens
a second search budget. `FIND_OFFICIAL_PHOTO_HOSTS` is the exact-host allowlist
for reviewed, venue-bound official files. `FIND_REUSABLE_PRODUCT_IMAGE_HOSTS`
contains only hosts whose agreements permit representative display. Both lists
start empty. A catalog photo also requires merchant provenance and matching
observed visual attributes. Public Stash does its own eligibility check.

Before either release-gate arm, run `tsx scripts/checkFindCohort.ts` from
backend. Record the emitted SHA-256 alongside both runs. The checker reports
missing inputs, source counts and human review fields. Record the reviewer,
intent, noteDisposition (none, target, tie or unsupported), products, places,
acceptableImages and usefulActions. Record variant, venue branch, timestamps
and tie alternatives with the corresponding human-labeled entities. An empty
reviewed list is valid. The current draft deliberately fails the release gate.

For matched-arm human scoring, set psql variable `run_id`, include
`find-quality.sql`, load reviewed rows into the temporary
`find_quality_review` table with psql's local copy command, and include the SQL
again in the same session. Review each cache condition independently. Require
150 paired cases for a complete cohort. Report post-delivery image and background
costs alongside extraction costs using the linked-operation report.

Instagram Reel and Camera/Gallery Find entrypoints use the existing four visual
services followed by the reasoner. The Gemini-first image provider is available
to the development benchmark only. YouTube Finds that need visual evidence
try the metered direct-video call first when eligible, and fall back to a single
download and the existing frame pipeline on provider failure or unusable
evidence. A usable receipt is replayed without repeating provider work.

The December 9 development replay compared four Reels and four stills using
identical frame bytes and the downstream reasoner, validator and ranker.
The legacy flow recovered 16 of 16 annotated targets and the revised flow
recovered 14. The revised flow recovered the cricket cutaways but missed the
top and jeans in the handbag Reel. Both flows kept two similar chairs separate
and read both printed model strings in the still and repeated-frame controls.
These scores cover candidates before the save cap. They do not verify merchant
matches. Keep this comparison experimental pending wider paired evaluation.
