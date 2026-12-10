// Only accepts the disposable Unix socket created by the local drill script.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import express from 'express';
import Redis from 'ioredis';
import {Queue,Worker} from 'bullmq';
import {registerApiHealth} from '../src/diagnostics/apiHealth';
import {overdueQueues,registerProgressProbe} from '../src/diagnostics/ingestionProgress';

async function main() {
  const socket=process.argv[2];
  assert.match(socket,/^\/private\/tmp\/mystash-crash-drill\.[A-Za-z0-9]+\/redis\.sock$/);
  const connection={path:socket,maxRetriesPerRequest:null};
  const redis=new Redis(connection);
  const queue=new Queue('ingest-pipeline',{connection});
  let resume!:()=>void;
  const pause=new Promise<void>(r=>{resume=r;});
  const worker=new Worker('ingest-pipeline',async job=>{if(job.name==='synthetic-stall')await pause;},{connection,concurrency:2});
  let offset=0;
  const app=express();
  let schemaReady = true;
  registerApiHealth(app, async () => schemaReady);
  const states:string[]=[];
  const ready=new Promise<void>(resolve=>{
    const monitor=registerProgressProbe(app,()=>overdueQueues(redis,Date.now()+offset,900000),(state)=>{states.push(state);resolve();});
    app.locals.monitor=monitor;
  });
  const server=app.listen(0,'127.0.0.1');
  try {
    await ready;await worker.waitUntilReady();
    const addr=server.address();assert.ok(addr && typeof addr==='object');
    const probe=()=>fetch('http://127.0.0.1:'+addr.port+'/ready/ingestion-progress');
    assert.equal((await probe()).status,200);
    const checkHealth = async (ok: boolean) => {
      const response = await fetch('http://127.0.0.1:' + addr.port + '/health');
      assert.equal(response.status, ok ? 200 : 503);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.deepEqual(await response.json(), {ok});
    };
    await checkHealth(true);
    schemaReady = false;
    await checkHealth(false);
    assert.equal((await probe()).status, 200);
    schemaReady = true;
    const active=once(worker,'active');
    await queue.add('synthetic-stall',{canary:'private-sentinel'});
    await active;
    const completion=once(worker,'completed');
    await queue.add('synthetic-healthy',{});
    await completion;
    offset=900001;
    await app.locals.monitor.poll();
    const failed=await probe();assert.equal(failed.status,503);assert.deepEqual(await failed.json(),{ready:false});
    await checkHealth(true);
    const drained=once(worker,'completed');resume();await drained;
    await app.locals.monitor.poll();assert.equal((await probe()).status,200);
    assert.deepEqual(states,['ready','overdue','ready']);
    console.log('PASS real Redis/BullMQ and HTTP: active synthetic job exceeded simulated 15 minutes while another completed; 200 -> 503 -> 200.');
  } finally {
    resume();app.locals.monitor.stop();server.closeAllConnections();server.close();
    await worker.close();await queue.close();redis.disconnect();
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
