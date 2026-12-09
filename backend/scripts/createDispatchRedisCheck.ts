// Called only by the disposable FinOps SQL fixture with its private Unix socket.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Queue, Worker, QueueEvents } from 'bullmq';
import type { SupabaseClient } from '@supabase/supabase-js';
import { executeCreateDispatch, startCreateRelay } from '../src/workers/createDispatch';
import type { IngestPipelineJobData } from '../src/workers/queue';

async function main() {
  const [dir, op, gen, phase] = process.argv.slice(2);
  assert.match(dir, /^\/tmp\/finops-[a-zA-Z0-9_-]+$/);
  const literal = (value: unknown) => {
    const text = String(value);
    assert.match(text, /^(?:[0-9a-f-]{36}|\d+|true|false)$/);
    return "'" + text + "'";
  };
  const sql = (query: string) => execFileSync('psql', ['-XAtq','-v','ON_ERROR_STOP=1',
    '-h',dir,'-U','postgres','-d','postgres','-c',query], {encoding:'utf8'}).trim();
  // Exercise the actual RPCs. Only the PostgREST transport is replaced.
  const db = { rpc(name: string, args: Record<string,unknown> = {}) {
    assert.match(name, /^create_dispatch_(due|expired|start|end|heartbeat)$/);
    const params = Object.entries(args).map(([key,value]) => {
      assert.match(key, /^p_[a-z]+$/);
      return key + ' => ' + literal(value);
    }).join(',');
    const call = name + '(' + params + ')';
    const many = name.endsWith('_due') || name.endsWith('_expired');
    const data = JSON.parse(sql(many
      ? "select coalesce(json_agg(t),'[]') from " + call + " t"
      : 'select to_json(' + call + ')'));
    const promise = Promise.resolve({data,error:null});
    return Object.assign(promise, {abortSignal: () => promise});
  }} as unknown as SupabaseClient;
  const connection = {path: join(dir,'redis.sock'),maxRetriesPerRequest:null};
  const name = 'ingest-pipeline';
  const queue = new Queue<IngestPipelineJobData>(name,{connection});
  const jobId = 'create-' + gen + '-0';
  const stop = startCreateRelay(db,queue);
  let worker: Worker | undefined;
  let events: QueueEvents | undefined;
  try {
    const deadline = Date.now()+10000;
    let job = await queue.getJob(jobId);
    while (!job && Date.now()<deadline) {
      await delay(50);
      job = await queue.getJob(jobId);
    }
    assert.ok(job);
    assert.equal(job.data.ingestRequestId,op);
    if (phase==='consume') {
      events = new QueueEvents(name,{connection});
      await events.waitUntilReady();
      const completed = job.waitUntilFinished(events,10000);
      worker = new Worker<IngestPipelineJobData>(name,j => executeCreateDispatch(db,j.data,async () => {
        // A local receipt stands in for paid work. No external provider is configured.
        sql("insert into create_dispatch_fixture_runs values (" + literal(op) + ")");
        sql("update ingest_requests set status='ready_for_review' where id=" + literal(op));
      }, j.data.dispatchAttempt!),{connection});
      await completed;
      assert.equal(sql('select count(*) from create_dispatch_fixture_runs'),'1');
    } else assert.equal(phase,'enqueue');
  } finally {
    stop();
    await worker?.close();
    await events?.close();
    await queue.close();
  }
}
void main().catch(error => {console.error(error); process.exitCode=1;});
