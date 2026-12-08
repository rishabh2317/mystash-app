/** Explicit $0 Render testing entrypoint. Never used by existing Mac services. */
import 'dotenv/config';
import { existsSync, readFileSync } from 'node:fs';
import { logger } from './logger';
import { registeredFreeTestWorkers } from './workers/freeTestBudget';
import { getBullmqCommandRedis } from './workers/redisConnection';
import { createSupabaseAdmin } from './supabase';
import { startAnalyticsMaintenance } from './analytics/worker';
import { startNotificationWorker } from './notifications/jobs/startNotificationWorker';

process.env.NODE_ENV = 'production';
process.env.MYSTASH_RENDER_FREE_TEST = 'true';
process.env.INGEST_WORKER_EMBEDDED = 'true';
// The API and embedded workers share this profile. Allow a runtime opt-out.
process.env.FINOPS_METERING_ENABLED ??= 'true';
process.env.FIND_SCOPED_BRANCHES_ENABLED ??= 'true';
process.env.FIND_VISUAL_RECOVERY ??= 'true';
process.env.FIND_GEMINI_YOUTUBE_FALLBACK ??= 'true';
process.env.REDIS_REQUIRED = 'true';
process.env.SEARCH_ENV = 'development';
process.env.SEARCH_INDEX_BACKEND = 'postgres_qa';
process.env.EMBEDDING_PROVIDER = 'local';
// This QA service owns its own notification materializer and consent-aware analytics
// rollups, so capture feedback and Creator Analytics do not depend on a Mac process.
process.env.ANALYTICS_MAINTENANCE_ENABLED = 'true';
process.env.ANALYTICS_ROLLUPS_ENABLED = 'true';
process.env.ANALYTICS_ADMIN_ROLLUPS_ENABLED = 'true';
process.env.ANALYTICS_INTEREST_WORKER_ENABLED = 'false';
// The worker validates the sender token when push is enabled.
// Use the same opt-in for terminal Find events unless the operator overrides it.
process.env.FIND_NOTIFICATIONS_ENABLED ??= process.env.NOTIFICATIONS_PUSH_ENABLED === 'true' ? 'true' : 'false';

function containerMemory(): number | null {
  for (const file of ['/sys/fs/cgroup/memory.current', '/sys/fs/cgroup/memory/memory.usage_in_bytes']) {
    try { const value = Number(readFileSync(file, 'utf8').trim()); if (Number.isFinite(value)) return value; } catch {}
  }
  return null;
}

async function main() {
  if (!process.env.REDIS_URL) throw new Error('Dedicated test REDIS_URL required; never use Mac Redis');
  if (process.env.RENDER !== 'true') throw new Error('Render free-test entrypoint is restricted to Render');
  const pushSecret = '/etc/secrets/expo-token';
  if (process.env.NOTIFICATIONS_PUSH_ENABLED === 'true' && !process.env.EXPO_ACCESS_TOKEN && existsSync(pushSecret)) {
    process.env.EXPO_ACCESS_TOKEN = readFileSync(pushSecret, 'utf8').trim();
  }
  const {checkGeminiModelAccess} = await import('./providers/video/geminiAccess');
  setTimeout(() => { void checkGeminiModelAccess(); }, 10000).unref();
  setTimeout(async () => {
    const id = '233d5905-7003-4a86-89dc-a18cbb6551e7';
    try {
      const {withOperation} = await import('./finops/meter');
      const {analyzeFindVideo} = await import('./providers/video/geminiFindVideo');
      await withOperation({id,kind:'background',action:'hosted_gemini_validation',sourceType:'youtube'},async()=>{
        const db=createSupabaseAdmin();
        const {error}=await db.from('finops_benchmark_members').insert({operation_id:id,run_id:id,arm:'hosted_taj_validation'});
        if(error) return;
        const rows=await analyzeFindVideo('LL0zhhTtHz0',{products:false,places:true},process.env.GEMINI_API_KEY ?? '', 'Beauty of Taj #monument');
        logger.info({identified:rows.map(r=>r.item)},'gemini.hosted_validation.completed');
      });
    } catch(e) {
      logger.warn({reason:e instanceof Error && /^Gemini clip HTTP [0-9]{3} [A-Z_ ]+$/.test(e.message) ? e.message : 'validation_incomplete'},'gemini.hosted_validation.failed');
    }
  },15000).unref();
  const { httpServer } = await import('./index');
  const admin = createSupabaseAdmin();
  const analyticsMaintenance = startAnalyticsMaintenance(admin);
  const notificationWorker = startNotificationWorker(admin);
  let peakContainerBytes = 0, peakRssBytes = 0, closing = false;
  const sample = () => {
    const mem = process.memoryUsage(), current = containerMemory();
    peakRssBytes = Math.max(peakRssBytes, mem.rss);
    if (current !== null) peakContainerBytes = Math.max(peakContainerBytes, current);
  };
  const sampler = setInterval(sample, 500); sampler.unref(); sample();
  const report = () => logger.info({ rssBytes: process.memoryUsage().rss, peakRssBytes,
    containerBytes: containerMemory(), peakContainerBytes, limitBytes: 512 * 1024 ** 2,
    registeredWorkers: registeredFreeTestWorkers().map(worker => worker.name) }, 'render.free_test.memory');
  const reporter = setInterval(report, 10_000); reporter.unref();
  const shutdown = async (signal: string) => {
    if (closing) return; closing = true;
    clearInterval(sampler); clearInterval(reporter); report();
    httpServer.close();
    logger.info({ signal }, 'render.free_test.draining');
    const deadline = setTimeout(() => process.exit(1), 25_000);
    analyticsMaintenance.close();
    await Promise.allSettled([...registeredFreeTestWorkers().map(worker => worker.close()),
      notificationWorker.close()]);
    getBullmqCommandRedis().disconnect(); clearTimeout(deadline);
    process.exit(0);
  };
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.once('SIGINT', () => void shutdown('SIGINT'));
  for (let i = 0; i < 100 && registeredFreeTestWorkers().length < 5; i++) {
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  const workers = registeredFreeTestWorkers();
  if (workers.length !== 5) { await shutdown('incomplete_worker_startup'); return; }
  await Promise.all(workers.map(worker => worker.waitUntilReady()));
  report(); logger.info('render.free_test.ready');
}

void main().catch(error => {
  logger.error({ message: error instanceof Error ? error.message : 'Startup failed' }, 'render.free_test.failed');
  process.exit(1);
});
