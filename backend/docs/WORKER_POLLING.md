# Render worker polling

Only the embedded Render test process starts the shared monitor. The standard
notification and ingestion processes retain their independent timers.

## Activation and rollback

Apply `20261220190000_worker_due_hints.sql` before starting the updated Render
process. The service-role-only function returns five booleans. It neither
claims work nor returns queue contents. The existing database claim functions
remain the authority for deadlines, attempts and leases.

Look for `workers.shared_poll.ready`. A missing function, bad shape, timeout or
RPC error logs `workers.shared_poll.independent_fallback`, wakes sleepers and
restores the original poll intervals. The monitor retries separately with
backoff capped at 60 seconds. To disable it set `RENDER_SHARED_POLLING=false`
and restart. No schema rollback is needed.

The monitor checks once per second, independent of active jobs. Successful
Create admission, campaign fan-out and inbox materialization also signal local
sleepers. Busy workers never register a second concurrent claim. A full batch
continues immediately where supported. Idle recovery sweeps run every 15 seconds
for Create, inbox and push, every 60 seconds for campaigns and offers. Keep
inbox and push sweeps below the 30-second stale-worker threshold. If eligibility
changes, update the hints to cover every eligible state and run the SQL tests.

## Measurement

Run from backend with Node 22 and PostgreSQL tools available.

- `npm run test:notifications:sql` uses a disposable local database.
- `node --import tsx --test src/workers/pollWakeups.test.ts` checks timing and recovery.
- `node --import tsx scripts/benchmarkWorkerPolling.ts` runs independent then
  shared scheduling for 59.8 seconds each, using the Supabase SDK with a dummy
  key, empty local HTTP fixtures and a fake push provider.

The initial loopback run measured 245 requests / 201,201 bytes versus 79 requests
/ 63,104 bytes. These are HTTP request headers and bodies, excluding transport
overhead, real latency, Redis, AI, media and unrelated traffic. Compare Render
service-initiated bytes per awake hour in comparable idle windows before and
after rollout. Also compare enqueue-to-claim latency, expired leases, overdue
notifications and pending offers. Revert via the switch if lag regresses.

## Phase 1.5 — outbound accounting

The embedded process emits `render.outbound` every five minutes and on shutdown.
`RENDER_EGRESS_METRICS=false` disables it. Only aggregate fixed labels are emitted.
Supabase poll labels identify the worker operation. The existing FinOps context
adds Find, Create, presentation or background attribution when present.
Regional Gemini requests are classified separately from other Supabase calls.
Redis and the database monitor count socket write deltas across reconnects.
Their request count is not measured. The meter never logs request contents,
IDs, URLs, headers, credentials or database connection strings.

HTTP figures estimate Node fetch traffic using Undici's sent headers and known
body lengths. Unknown streaming bodies are counted separately. This excludes
some generated framing, transport overhead, subprocesses, gRPC and other HTTP
clients. For example the Phase 1 fixture measured 61,456 estimated bytes vs
63,104 at the receiver. Use the receiver figures for comparisons. Render's
dashboard remains the billing authority. Confirm Redis placement and private
routing separately before treating Redis savings as billable savings.

## Phase 2 — optional database events

Apply `20261221000000_worker_wake_events.sql` after the hints migration. Set
`WORKER_SESSION_URL` as a secret with a verified TLS direct PostgreSQL or
session-mode connection to the same primary database. Use a restricted login
with CONNECT, schema USAGE and EXECUTE on public.worker_due_hints() only.
Do not use the transaction pooler. Configure the trusted PEM chain in
`WORKER_DB_CA` if needed. No login or credentials are created by the migration.

The listener reserves one session. Triggers send only queue names; LISTEN
subscribes before checking for outstanding work. The same claims and leases
handle duplicate hints. Scheduled work can become due without a database
write, so a compact one-second SQL safety check is retained. No new external
service is needed. Monitor PostgreSQL notification queue usage and keep
listeners outside long transactions. Avoid prepared transactions on writes
that emit NOTIFY. On disconnect HTTP checks continue during reconnect.
Remove the URL and restart to use only Phase 1 plus local wake-ups. To remove
the database triggers as well, drop wake_create, wake_inbox, wake_push,
wake_campaign and wake_offer from their respective tables before dropping
public.signal_worker_due(). Keep the Phase 1 hints function for HTTP fallback.

From backend, run `WORKER_SESSION_TEST=1 npm run test:notifications:sql` for
scratch rollback, reconnect and catch-up tests. Use `WORKER_BENCHMARK=1`
instead to also run the two 59.8 second idle windows. In the paired local
run Phase 1 sent 63,104 bytes. Session mode sent 19,828 HTTP bytes plus
2,974 PostgreSQL bytes (22,802 total, 63.9% lower). Compared to the earlier
201,201-byte independent timer baseline that is an 88.7% reduction.
These windows include startup. The scratch connection uses a Unix socket,
so production TCP/TLS overhead and network latency are excluded.

## Phase 2.5 — Redis idle blocking

Only the Render test profile changes BullMQ drainDelay from 5 to 30 seconds.
New jobs still signal the blocking Redis command. Lock renewal, delayed job
handling, concurrency, retries and stalledInterval are unchanged. Monitor
reconnects: a silently broken blocking socket can take longer to time out.
Set `RENDER_REDIS_IDLE_BLOCK=false` and restart to restore the default.

Run `node --import tsx scripts/benchmarkRedisIdle.ts` with redis-server
installed. Each variant runs five workers on a disposable Unix socket. The
32-second idle windows measured 17,975 bytes (5s), 7,245 (15s) and 4,555 (30s)
using Redis total_net_input_bytes. Across 30 samples per case, 5s vs 30s
p95 times were 6 vs 6 ms for immediate starts, 406 vs 407 ms for 350 ms
scheduled jobs, and 405 vs 405 ms for 350 ms retries. Do not extrapolate
these short, local windows into a guaranteed monthly Render bill.
