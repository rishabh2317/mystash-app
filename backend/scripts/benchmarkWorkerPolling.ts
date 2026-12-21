// Run from backend with node --import tsx scripts/benchmarkWorkerPolling.ts.
// Real workers, SDK and HTTP framing. Loopback only, no production keys or external calls.
import { startOutboundMeter } from '../src/diagnostics/outbound';
import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { createClient } from '@supabase/supabase-js';
import { startPollWakeups } from '../src/workers/pollWakeups';
import { startCreateRelay } from '../src/workers/createDispatch';
import { startOfferRecovery } from '../src/content-source/jobs/offerRecovery';
import { startCampaignFanOut } from '../src/notifications/jobs/campaignFanOut';
import { startOutboxMaterializer } from '../src/notifications/jobs/outboxMaterializer';
import { startPushDispatcher } from '../src/notifications/jobs/pushDispatcher';
import { FakePushProvider } from '../src/notifications/providers/FakePushProvider';
import { createNotificationRepository, createNotificationService, createPushRepository } from '../src/notifications/factory';

async function measure(shared: boolean, session = false) {
  let bytes = 0, requests = 0;
  const routes: Record<string, number> = {};
  const server = createServer(async (req, res) => {
    const route = req.url!.split('?')[0].split('/').pop()!;
    routes[route] = (routes[route] ?? 0) + 1;
    requests++;
    bytes += Buffer.byteLength(req.method + ' ' + req.url + ' HTTP/1.1\r\n\r\n');
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      bytes += Buffer.byteLength(req.rawHeaders[i] + ': ' + req.rawHeaders[i+1] + '\r\n');
    }
    for await (const chunk of req) bytes += chunk.length;
    const result = route === 'worker_due_hints'
      ? {create:false, outbox:false, push:false, campaign:false, offer:false}
      : route === 'find_claim_offer_retry' ? null : route === 'notification_health_snapshot' ? {} : [];
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(result));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('local fixture failed');
  const db = createClient('http://127.0.0.1:' + addr.port, 'x'.repeat(219), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const stopMeter = startOutboundMeter();
  const stop = shared ? startPollWakeups(db, session ? {host:process.env.PGHOST, port:Number(process.env.PGPORT),
    database:'postgres', user:'wake_reader', ssl:false} : undefined) : undefined;
  const relay = startCreateRelay(db, {add: async () => { throw new Error('unexpected job'); }});
  const offers = startOfferRecovery(db, {retryOffers: async () => { throw new Error('unexpected retry'); }});
  const outbox = startOutboxMaterializer(createNotificationRepository(db), { pushEnabled: true });
  const campaign = startCampaignFanOut(createNotificationService(db));
  const push = startPushDispatcher(createPushRepository(db), new FakePushProvider());
  await sleep(59_800);
  stop?.(); relay(); offers(); campaign.stop();
  await Promise.all([outbox.stop(), push.stop()]);
  await new Promise<void>(resolve => server.close(() => resolve()));
  const measured = stopMeter();
  const pgBytes = measured['postgres.monitor']?.bytes ?? 0;
  if (session && !pgBytes) throw new Error('session did not connect');
  console.log({shared, session, requests, bytes, pgBytes, routes});
  bytes += pgBytes;
  return bytes;
}

async function main() {
  if (process.env.WORKER_BENCHMARK==='1' && process.env.PGHOST?.startsWith('/')) {
    const after = await measure(true,true);
    const before = await measure(true);
    console.log('Phase 1 to session reduction (%)', (100*(1-after/before)).toFixed(1));
    return;
  }
  const baseline = await measure(false);
  const shared = await measure(true);
  console.log('Idle request byte reduction (%)', (100 * (1 - shared / baseline)).toFixed(1));
}
void main();
