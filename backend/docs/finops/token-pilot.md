# Mystash Token pilot

The policy stores the value of one daily allowance in integer microdollars. A policy with 100,000 Tokens worth 86,436 microdollars gives a Find or Create a maximum quote of 11,250 Tokens ($0.00972405). Initial pricing used the December 8, 2026 FBIL reference of 92.554 INR per USD to express the approved allowance once in USD. Settlement reads USD receipts and the policy pinned on the job. There is no currency-rate feed.

Apply the metering and wallet migrations before deploying API and workers. Set FINOPS_METERING_ENABLED and MYSTASH_TOKEN_PILOT_ENABLED to true on every participating service. The pilot requires explicit account enrollment. Verify the same release and flags on every process before enrolling the approved account.

## Backend administration

Use a verified Supabase user access token with server-managed app_metadata.mystash_token_admin=true. Resolve the intended account's UUID from Supabase Auth. Keep the admin credential separate from the account receiving a grant.

- POST /admin/tokens/policies with an empty JSON object creates a version from the packaged defaults. Override allowance, allowance_usd_micros, refill_seconds, find_quote, create_quote, cache_fee, charge_empty or charge_partial. The response includes the immutable version.
- PUT /admin/tokens/accounts/:id with policy (version number) and mode (shadow or enforce) assigns that account's policy. Changing the version affects new jobs. A change to allowance or interval applies on the next refill. Drain shadow reservations before switching to enforcement.
- POST /admin/tokens/accounts/:id/grants accepts amount (positive whole Tokens), requestId (UUID) and reason. Reuse that requestId when retrying a grant. The grant is available immediately and survives daily refills.
- GET /tokens/balance returns the authenticated account's spendable daily Tokens, top-up Tokens and refill time.
- GET /tokens/finds/:id and POST /tokens/finds/:id/retry require the owning user. A held share preserves the existing import and note. Retry reserves its original quote and wakes the normal share dispatcher. Refills and grants alone never start a held Find.

The user charge is the ceiling of verified gross provider USD times allowance divided by allowance USD, capped at the accepted quote. Round once after aggregating eligible child receipts. Presentation expenses are separate. A cache-only fee defaults to zero. Failed or abandoned work releases its reservation. An unfinished provider receipt delays settlement until recovery or expiry. Unknown expense remains in FinOps. Refills restore the daily bucket; unused daily Tokens from a prior period expire. The top-up bucket is spent second. Compare token_entries deltas per user against token_wallets and inspect token_jobs.charged for the settled charge.

Run python3 backend/scripts/finopsSqlScratch.py from the repository root for disposable PostgreSQL coverage. Before the first live deduction, replay an actual pilot Find in shadow, let child jobs drain, and reconcile the shadow entries with the FinOps receipts.

## Settlement and recovery

An open worker child keeps its reservation until the child drains. With no open child, a successful operation waits for pending receipts until expiry. At expiry it settles the eligible, fully priced receipts already observed, subject to the pinned policy and quote. A later receipt updates FinOps only. A failed or abandoned operation releases its hold. Daily refunds apply only within the original refill period, and unused top-ups return across periods.

For settlements written after the settlement migration, join token_entries.reservation_entry_id to the original reservation entry. verified_usd is eligible priced usage at finalization, before policy exemptions and the cap. unresolved_receipts records the count at that instant. A retry of a failed Create gets a fresh reservation and receipt window after the previous child drains.

Workers emit the structured warning token.settlement.alert when reservations remain open five minutes after expiry, when recent unattributed operations have external attempts, or when a sampled wallet differs from its ledger. External attempts include pending or unpriced spend. Workers share one five-minute health-check interval. Each check compares at most 25 wallets in rotation and examines unattributed operations admitted in the last ten minutes. Alert delivery requires a log alert rule for this event. Monitor token.health.deferred and token.reconciliation.deferred for failed checks. Deploy the database migration before the worker update.
