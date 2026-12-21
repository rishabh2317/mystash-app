import type { SupabaseClient } from '@supabase/supabase-js';
import { connectWorkerSession } from './workerSession';
import type { ClientConfig } from 'pg';
import { logger } from '../logger';

// Only the co-located Render workers opt in. Standalone processes retain
// independent timers. Full sweeps also bound recovery from a false negative.
const sweepMs = { create: 15_000, outbox: 15_000, push: 15_000, campaign: 60_000, offer: 60_000 };
type QueueName = keyof typeof sweepMs;
const queues = Object.keys(sweepMs) as QueueName[];
const waiting = new Map<QueueName, Set<() => void>>();
let enabled = false;
let latest: Record<QueueName, boolean> | undefined;

export function wakeWorker(name: QueueName) {
  if (!enabled) return;
  for (const wake of [...(waiting.get(name) ?? [])]) wake();
}

/** Register only between batches. A signal racing a timer can run the job once at most. */
export function schedulePoll(name: QueueName, run: () => void, normalMs: number, idle: boolean) {
  // A due hint can describe an unclaimable row (e.g. a hidden Find).
  // In that case never accelerate the existing retry or error cadence.
  const sleep = latest?.[name] === false && idle && normalMs > 0;
  const listeners = waiting.get(name) ?? new Set<() => void>();
  let done = false;
  function cancel() {
    done = true;
    clearTimeout(timer);
    listeners.delete(wake);
  }
  function wake() {
    if (done) return;
    cancel();
    run();
  }
  const timer = setTimeout(wake, sleep ? sweepMs[name] : normalMs);
  if (name === 'create') timer.unref();
  if (sleep) {
    waiting.set(name, listeners);
    listeners.add(wake);
  }
  return cancel;
}

export function startPollWakeups(db: SupabaseClient, session?: ClientConfig) {
  if (enabled) throw new Error('Worker monitor already started');
  enabled = true;
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let failures = 0;
  const controller = new AbortController();
  const listener = session && connectWorkerSession(session, name => {
    if (!stopped && queues.includes(name as QueueName)) wakeWorker(name as QueueName);
  });

  async function check() {
    const start = performance.now();
    try {
      const hints = listener && await listener.hints();
      if (stopped) return;
      const { data, error } = hints === undefined
        ? await db.rpc('worker_due_hints').abortSignal(AbortSignal.any([controller.signal, AbortSignal.timeout(1000)]))
        : { data:hints, error:null };
      if (stopped) return;
      if (error || !data || !queues.every(name => typeof data[name] === 'boolean')) {
        throw new Error('Worker hints unavailable');
      }
      if (!latest) logger.info('workers.shared_poll.ready');
      latest = data;
      failures = 0;
      for (const name of queues) if (data[name]) wakeWorker(name);
    } catch {
      if (stopped) return;
      latest = undefined;
      if (++failures === 1) logger.warn('workers.shared_poll.independent_fallback');
      for (const name of queues) wakeWorker(name);
    }
    // Never overlap requests. Back off only the optional monitor on failure.
    const delay = failures ? Math.min(60_000, 1000 * 2 ** Math.min(failures, 6))
      : Math.max(0, 1000 - (performance.now() - start));
    if (!stopped) timer = setTimeout(check, delay);
  }
  void check();
  return () => {
    stopped = true;
    enabled = false;
    latest = undefined;
    controller.abort();
    listener?.close();
    clearTimeout(timer);
  };
}
