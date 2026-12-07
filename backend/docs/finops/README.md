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
