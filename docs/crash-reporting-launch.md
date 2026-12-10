# Mystash launch crash reporting

Use one Sentry React Native project for Android, iOS and both uptime checks. Staging and production events share the project and carry distinct environment tags. The release owner receives email and tracks remediation in the Sentry issue.

## Sentry

1. In the intended organization and data region, create a React Native project named `mystash` (or use its actual slug below). Copy the public DSN from Project Settings → Client Keys. Record the organization and project **slugs**. The SDK and Expo plugin are already in this repository.
2. In project security settings enable data scrubbing and prevent storage of IP addresses. Restrict project and symbol access to release responders. Check the plan's retention period before enabling capture. Configure server-side scrubbing for native exception values, top-level messages, user and request data, breadcrumbs and extra context. Preserve stack coordinates, symbol identifiers, environment and release. Native reports bypass the JavaScript scrubber. Review raw staging payloads including paths, device metadata and attachments before enabling native capture in production.
3. In organization settings create a dedicated build auth token for source-map and native debug-file uploads (organization token with `org:ci`). Store the token directly in EAS as a secret. The DSN goes in the app. The auth token belongs only on the builder. [Expo's Sentry guide](https://docs.expo.dev/guides/using-sentry/)
4. Verify the release owner's member email and enable email delivery in that member's notification preferences. Under Monitors & Alerts create an alert for **new and regressed error issues** in this project and the production environment. Send email to that member. Leave the severity filter open so a crash classified as an error still alerts. Use staging temporarily to verify delivery, then select production. Check the email reaches the monitored inbox.
5. Under Monitors & Alerts → Monitors create exactly two Uptime monitors in this project. Use the public HTTPS origin of the **production API**. Name them “Mystash API” (`GET /health`) and “Mystash ingestion” (`GET /ready/ingestion-progress`). Set both to expect HTTP 200, every minute, 10-second timeout, two consecutive failures to open and two successes to resolve. Attach an uptime alert to both monitors that emails the same member on a new or regressed outage and on resolution. Keep the mobile environment filter on the mobile alert only. Confirm the subscription permits the second monitor and review the displayed cost. [Sentry uptime settings](https://docs.sentry.io/product/monitors-and-alerts/monitors/uptime-monitoring/) · [Sentry alerts](https://docs.sentry.io/product/monitors-and-alerts/alerts/)

## EAS

In the Mystash EAS project open Environment variables. Apply each entry to **both preview and production**. Keep existing API, authentication and signing configuration for the intended environment.

| Variable | Visibility | Value |
| --- | --- | --- |
| `MYSTASH_MOBILE_SENTRY_DSN` | Plain text | Public DSN of the single Sentry project |
| `SENTRY_ORG` | Plain text | Organization slug |
| `SENTRY_PROJECT` | Plain text | React Native project slug |
| `SENTRY_AUTH_TOKEN` | Secret | Build auth token |

The profiles in `eas.json` enable reporting, label events and select drill mode. Leave those settings in the profiles. The release name is generated from the Expo version and build commit. Build signed candidates from a clean checkout. Ensure the staging profiles point to the intended staging API and Supabase project. Use synthetic data. [EAS build environment variables](https://docs.expo.dev/eas/environment-variables/usage/)

1. Run `eas build --profile diagnostics-staging-js --platform all` and `eas build --profile diagnostics-staging-native --platform all`. Use registered iOS test devices and a physical Android device. Install and open each candidate with the debugger detached. The intentional drill fires once per installation, release and mode. Relaunch after a crash to allow delivery.
2. For each OS and mode verify the staging event, release, readable source line or native symbol and actual alert email. Inspect the raw events for private messages, account data, URLs and attachments. Check EAS upload logs, matching Hermes maps and the platform's dSYMs or Android symbols/mapping as applicable. Native capture begins during JS bootstrap, so an earlier startup crash can escape it.
3. Once native payloads pass review, add `MYSTASH_NATIVE_CRASH_REPORTING=true` (Plain text) to preview and production for native capture in the clean candidates. Build a clean internal candidate with `eas build --profile diagnostics-staging --platform all` and smoke-test normal startup. Restore the crash alert to production. When shipping, use `eas build --profile production --platform all`. Production rejects a drill. For a later OTA update, upload the maps from that exact update. [Expo upload instructions](https://docs.expo.dev/guides/using-sentry/)

## API host and verification

Deploy the verified commit when authorized. On the Render API set `MYSTASH_DIAGNOSTICS_WORKER_PROBE=true` and use the same Redis database as the ingestion queues. Keep the host restart check as configured. The external API check reports Find schema readiness. The separate ingestion check reads a cached queue-progress sample. By default the sampler checks every 30 seconds, treats work aged 15 minutes as overdue, and returns 503 for failed or stale samples. Idle queues can be healthy. This check detects overdue queued work and does not prove an idle worker is online.

Confirm HTTP 200 and the expected boolean body from both production URLs before enabling external alerts. Test the uptime delivery chain using a controlled staging fixture that can fail and recover, then verify the final monitor targets. Record the issue, email receipt and recovery; avoid inducing a production outage. For the original audit acceptance, link the signed crash, readable stack, worker outage, acknowledgement, corrective canary and closure, including detection and mitigation times. A separate paging or ticketing service is optional.

## Local verification

Run `bash scripts/diagnostics-drill.sh`. It exercises the installed Sentry JS client using an in-memory transport, verifies field filtering and attachment rejection, checks build-profile behavior and drives both Express routes using disposable Redis and BullMQ. The schema response is controlled and job age is simulated. Hosted symbolication, signed native events, inbox delivery and production monitor recovery require the operator steps above.
