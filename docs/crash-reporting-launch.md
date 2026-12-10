# P0 #5 · Release crashes and paging

## Launch configuration

Use Sentry for mobile exceptions, native crash reports and external uptime checks. Use separate staging and production mobile projects and an operations project for HTTP monitors. Route critical incidents to one PagerDuty service with a primary and backup. Track fixes in the existing issue tracker. A responder can link a ticket manually; repository integration is optional. This fits Expo SDK 54, React Native 0.81 and the existing API and worker processes. [Expo setup](https://docs.expo.dev/guides/using-sentry/) · [Uptime](https://docs.sentry.io/product/monitors-and-alerts/monitors/uptime-monitoring/) · [PagerDuty](https://docs.sentry.io/integrations/notification-incidents/pagerduty/)

Recommended starting policy: 30 days of error-event retention if available on the approved plan, disabled IP storage, project data scrubbing and restricted access to private source maps and native symbols. Approve the storage region, available retention period, monthly spend ceiling and operational collection policy before enabling. Use synthetic data in staging. Keep symbol artifacts available through the supported lifetime of a release. Treat the Git SHA, debug ID and symbol access as part of release operations. [Sentry data scrubbing](https://docs.sentry.io/security-legal-pii/scrubbing/advanced-datascrubbing/)

## Mobile setup

The SDK starts before Expo Router on opted-in native release builds. The default app, Metro development sessions and public web omit initialization. Mobile JS capture rebuilds each outgoing error from a small allowlist. It retains the standard error class, fatal level, handled state, build identity, bundle coordinates and source-map debug ID. Request data, user identity, messages, URLs, breadcrumbs, arbitrary tags, frame locals and attachments are excluded. Tracing, replay, screenshots and session reporting are off.

Native OS crashes bypass the JavaScript scrubber. Native collection is separately enabled. The native SDK uses its own crash format and can include native exception text, device metadata and paths. Configure project-side scrubbing, then inspect both raw staging event types and their attachments before authorizing production native capture. In both projects enable IP stripping and remove native exception values, top-level messages, user data, HTTP context, breadcrumbs and extra data. Keep stack coordinates, native symbols, debug IDs and release identifiers. Check a synthetic private marker in the native exception message in the staging privacy review. The native client starts during JS initialization. Failures before that point are outside this capture path.

| Build setting | Value or purpose |
| --- | --- |
| EAS profile | `diagnostics-staging` for internal signed release-mode candidates, `production` for an approved rollout |
| `MYSTASH_CRASH_REPORTING` | `true` enables the plugin, Metro debug IDs and runtime capture. Set during both config evaluation and bundling. |
| `MYSTASH_MOBILE_SENTRY_DSN` | Public mobile project DSN for this environment. Use distinct projects and DSNs. |
| `SENTRY_ORG`, `SENTRY_PROJECT` | Project slugs corresponding to that DSN |
| `MYSTASH_DIAGNOSTICS_RELEASE` | `mystash@<app-semver>+<git-sha>`, using the actual release commit |
| `SENTRY_AUTH_TOKEN` | Build-environment secret for release creation and symbol/source-map uploads. Never put it in app extra, source control or chat. |
| `MYSTASH_NATIVE_CRASH_REPORTING` | `true` also enables native crash handling. Approve native payloads separately. |
| `MYSTASH_DIAGNOSTICS_DRILL` | Staging only: `js` or `native`. Each drill runs once per release/type per installation. Leave unset for a clean canary and production. |

Use the approved staging API and Supabase configuration and a synthetic account. Start the signed staging app with the debugger detached, let the one-shot drill run, then relaunch for pending native crash delivery. The Xcode project has the Sentry bundle and debug-symbol phases. Android has the Sentry source-map, ProGuard mapping and native symbol integration with native source inclusion off. Verify actual remote uploads per artifact and OS. For future OTA releases, upload the exact update's matching source maps as part of publishing. [Expo build and update instructions](https://docs.expo.dev/guides/using-sentry/)

## Worker and availability alerts

Enable `MYSTASH_DIAGNOSTICS_WORKER_PROBE=true` on the API pointed at the same Redis database as its five ingestion queues. A separate Redis client samples each queue every 30 seconds; public GET requests read only the cached boolean. Both embedded and dedicated workers use the same queue keys. The local default for `MYSTASH_DIAGNOSTICS_JOB_MAX_AGE_MS` is 900000. Confirm the threshold against normal extraction durations. An overdue active job, old waiting or prioritized head, overdue delayed work, failed Redis sample, or sample older than 90 seconds makes the endpoint return 503. Future scheduled work and waiting work on deliberately paused queues do not page. Inspect the fixed queue names in `diagnostics.ingestion_progress` transition logs to locate the affected queue. Keep worker progress separate from the hosting platform's process restart check.

Configure external GET monitors for `/ready/ingestion-progress` and `/ready/ingestion` on the authorized staging or production host. The existing `/health` tests API schema readiness. The external monitor can detect an unavailable process or HTTP service even when the process cannot emit an alert. Suggested initial settings are a one-minute interval, two consecutive failures to page and two successes to recover. Add these tolerances to the 15-minute job threshold when assessing detection time.

Create an issue for each new or regressed production fatal. Page on a confirmed launch-blocking crash, repeated fatal group within ten minutes, or sustained worker unavailability. Route individual lower-severity errors to triage. Use one incident per issue/group and environment. Direct staging drills to the agreed test recipient. Suggested acknowledgement target is five minutes with escalation to the backup.

## Acceptance record

1. For each signed Android and iOS candidate record platform, release, build identifier, commit and environment. Confirm the upload job, JS debug ID, and native dSYM UUID, mapping or native build ID appropriate to the captured failure.
2. Trigger the staging JS and native drills separately. Link the Sentry issue and verify that a release stack identifies the intended source line or native symbol. Inspect payloads for synthetic privacy canaries and confirm server-side IP handling. A rejected payload blocks production activation of that capture mode.
3. In an isolated staging Redis/worker fixture, hold a synthetic job beyond the approved threshold while a second job completes. Record HTTP 503, incident ID and acknowledgement. Release the fixture job, verify HTTP 200 and confirm the incident recovers.
4. Assign a ticket containing only the sanitized stack location, release and issue link. Build a clean canary with the drill removed, exercise its corresponding path, verify no recurrence over the agreed observation window and resolve the issue and ticket. Record UTC failure, first detection, human acknowledgement, mitigation and closure timestamps. Report detection and mitigation durations separately for each scenario.

## Local evidence

`bash scripts/diagnostics-drill.sh` serializes an error through the installed Sentry JavaScript client to an in-memory transport, checks that private fixture data is absent and an attachment-bearing event is dropped, then runs a real local Redis/BullMQ and loopback HTTP drill. Job age is advanced in the test; the drill does not claim a measured external paging latency.

Offline Expo prebuild generated Android and iOS integrations. Offline exports produced Android and iOS Hermes bytecode and matching maps. `node scripts/check-crash-symbols.cjs <android.hbc> <ios.hbc>` verified the embedded debug IDs and mapped the synthetic throw back to its TypeScript line. No signed device crash, hosted symbol processing, human acknowledgement, ticket or canary closure was exercised locally.
