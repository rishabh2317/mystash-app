import { schedulePoll, wakeWorker } from './pollWakeups';
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Queue } from 'bullmq';
import { withTimeout } from './redisConnection';
import { logger } from '../logger';
import type { IngestPipelineJobData } from './queue';

export async function admitCreate(db: SupabaseClient, ingestId: string, traceId: string,
  options: { collectionId?: string; retry?: boolean } = {}) {
  const { data, error } = await db.rpc('create_dispatch_admit', {
    p_ingest: ingestId, p_trace: traceId, p_collection: options.collectionId ?? null,
    p_retry: options.retry ?? false, p_pilot: process.env.MYSTASH_TOKEN_PILOT_ENABLED === 'true',
  });
  if (!error && !data) throw Object.assign(new Error('Create requires an available Token reservation'), { statusCode: 409 });
  if (error) throw Object.assign(new Error('Create dispatch is temporarily unavailable'), { statusCode: 503 });
  wakeWorker('create');
}

type DispatchRow = { ingest_id: string; generation: string; trace_id: string; attempts: number; child_id: string | null };

export function startCreateRelay(db: SupabaseClient, queue: Pick<Queue<IngestPipelineJobData>,'add'>) {
  let stopped = false;
  let nextReview = 0;
  let cancel: (() => void) | undefined;
  async function tick() {
    let idle = false;
    try {
      if (Date.now() >= nextReview) {
        nextReview = Date.now() + 60000;
        const review = await db.rpc('create_dispatch_expired').abortSignal(AbortSignal.timeout(5000));
        if (review.error) throw review.error;
        for (const ingestId of review.data ?? []) logger.error({ ingestId }, 'create.dispatch.reconciliation_required');
      }
      const { data, error } = await db.rpc('create_dispatch_due').abortSignal(AbortSignal.timeout(5000));
      if (error) throw error;
      idle = data?.length === 0;
      for (const row of (data ?? []) as DispatchRow[]) {
        if (stopped) break;
        // Persisted attempt count also bounds retries across Redis data loss.
        await withTimeout(queue.add('run', { ingestRequestId: row.ingest_id, traceId: row.trace_id,
          dispatchGeneration: row.generation, dispatchAttempt: row.attempts, tokenChildId: row.child_id ?? undefined },
        { jobId: 'create-' + row.generation + '-' + row.attempts, attempts: 1, removeOnFail: true }), 5000, 'create.dispatch.enqueue');
      }
    } catch { logger.warn('create.dispatch.relay_unavailable'); }
    finally { if (!stopped) cancel = schedulePoll('create', tick, 1000, idle); }
  }
  void tick();
  return () => { stopped = true; cancel?.(); };
}

export async function executeCreateDispatch<T>(db: SupabaseClient, data: IngestPipelineJobData,
  run: (attempt: number) => Promise<T>, attempt: number) {
  const runner = randomUUID();
  const args = { p_ingest: data.ingestRequestId, p_generation: data.dispatchGeneration, p_runner: runner };
  const claim = await db.rpc('create_dispatch_start', {...args, p_attempt: attempt});
  if (claim.error) throw claim.error;
  if (!claim.data) return;
  const heartbeat = setInterval(() => {
    void Promise.resolve(db.rpc('create_dispatch_heartbeat', {p_ingest: data.ingestRequestId, p_runner: runner})
      .abortSignal(AbortSignal.timeout(5000))).then(r => {
        if (r.error) logger.warn({ ingestId: data.ingestRequestId }, 'create.dispatch.heartbeat_failed');
      }).catch(() => logger.warn('create.dispatch.heartbeat_failed'));
  }, 30000);
  heartbeat.unref();
  let failed = true;
  try {
    const value = await run(attempt);
    failed = false;
    return value;
  } finally {
    clearInterval(heartbeat);
    const result = await db.rpc('create_dispatch_end', { ...args, p_failed: failed });
    if (result.error) throw result.error;
  }
}

// Adopt a pre-migration BullMQ delivery under the same database claim. When
// admission already exists, its durable relay is responsible for delivery.
export async function executeLegacyIngest<T>(db: SupabaseClient, job: IngestPipelineJobData, attempt: number, run: () => Promise<T>) {
  const { data, error } = await db.rpc('create_dispatch_legacy', {
    p_ingest: job.ingestRequestId, p_trace: job.traceId, p_child: job.tokenChildId ?? null, p_attempt: attempt,
  });
  if (error) throw error;
  if (!data) return;
  return executeCreateDispatch(db, { ...job, dispatchGeneration: data }, run, attempt);
}
