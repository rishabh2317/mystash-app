// Local-only. One disposable server per variant, Unix socket only.
import { startOutboundMeter } from '../src/diagnostics/outbound';
import { MeteredConnector } from '../src/workers/redisConnection';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import Redis from 'ioredis';
import { Queue, Worker } from 'bullmq';

async function measure(drainDelay: number) {
  const dir = await mkdtemp(join(tmpdir(), 'ms-'));
  const path = join(dir, 'r');
  const server = spawn('redis-server', ['--port','0','--unixsocket',path,'--dir',dir,'--save','','--appendonly','no'], {stdio:'ignore'});
  const exit = once(server,'exit');
  const redis = new Redis({path, Connector:MeteredConnector, maxRetriesPerRequest:null, retryStrategy:n => n < 30 ? 50 : null});
  redis.on('error', () => {}); // socket may not exist during startup
  const starts: Record<string, number[]> = {};
  const workers: Worker[] = [];
  const queues: Queue[] = [];
  const bytes = async () => Number(/total_net_input_bytes:(\d+)/.exec(await redis.info('stats'))![1]);
  try {
    await redis.ping();
    for (let i=0;i<5;i++) {
      const name = 'bench-'+i;
      queues.push(new Queue(name,{connection:redis}));
      workers.push(new Worker(name, async job => {
        (starts[job.name] ??= []).push(Date.now());
        if (job.name.startsWith('retry') && job.attemptsMade===0) throw new Error('transient');
      }, {connection:redis, drainDelay, concurrency:i===0 ? 1 : 2}));
    }
    await Promise.all(workers.map(w=>w.waitUntilReady()));
    await sleep(500);
    const before = await bytes();
    await sleep(32_000);
    const idleBytes = await bytes()-before;
    const latencies: number[] = [];
    const waitFor = async (key:string,count=1) => {
      const end=Date.now()+3000;
      while ((starts[key]?.length ?? 0)<count && Date.now()<end) await sleep(2);
      assert.equal(starts[key]?.length,count);
    };
    for(let i=0;i<30;i++) {
      const key='now'+i;
      const start=Date.now();
      await queues[i%5].add(key,{});
      await waitFor(key);
      latencies.push(starts[key][0]-start);
      await sleep(15);
    }
    const delayed:number[]=[], retries:number[]=[];
    for(let i=0;i<30;i++) {
      const at = Date.now();
      const later='later'+i,retry='retry'+i;
      await queues[1].add(later,{}, {delay:350});
      await queues[2].add(retry,{}, {attempts:2,backoff:{type:'fixed',delay:350}});
      await Promise.all([waitFor(later),waitFor(retry,2)]);
      delayed.push(starts[later][0]-at);
      retries.push(starts[retry][1]-starts[retry][0]);
    }
    assert.ok(Math.min(...delayed,...retries)>=345);
    assert.equal(Object.values(starts).flat().length,120);
    const delayedP95=delayed.sort((a,b)=>a-b)[28], retryP95=retries.sort((a,b)=>a-b)[28];
    assert.ok(workers.every(w=>w.opts.stalledInterval===30000));
    return {drainDelay,idleBytes,p95Ms:latencies.sort((a,b)=>a-b)[28],delayedP95,retryP95};
  } finally {
    await Promise.all([...workers,...queues].map(w=>w.close()));
    redis.disconnect();
    server.kill();
    await exit;
    await rm(dir,{recursive:true,force:true});
  }
}
const report = startOutboundMeter();
void Promise.all([5,15,30].map(measure)).then(rows=>{
  console.table(rows);
  assert.ok(report().redis.bytes >= rows.reduce((sum,row)=>sum+row.idleBytes,0));
});
