// Disposable Redis and PostgreSQL only. The parent samples the three read paths
// while two child processes share BullMQ locks and run synthetic extraction.
import assert from 'node:assert/strict';
import {execFile, fork} from 'node:child_process';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {Queue,Worker} from 'bullmq';
import Redis from 'ioredis';
import {runFairExtraction} from '../src/workers/fleetExtraction';
import {preparePoolAdmission} from '../src/workers/poolAdmission';
import {queuePressure} from '../src/workers/ingestionRuntime';

const [socket,stash,port,finops,mode]=process.argv.slice(2);
assert.match(socket,/^\/tmp\/finops-[\w-]+\/pool-test\.sock$/);
process.env.MYSTASH_EXTRACTION_SLOTS='3';
process.env.MYSTASH_ACCOUNT_SLOTS='1';
const connection={path:socket,maxRetriesPerRequest:null};
const queues=['content-source-processing','ingest-pipeline'];
const redis=new Redis(connection);
async function consume(){
  const workers=queues.map(name=>new Worker(name,job=>runFairExtraction(redis,job,job.data.owner,async()=>{
    const owner='running:'+job.data.owner;
    const counts=await redis.multi().incr(owner).incr('active').exec();
    assert.equal(counts?.[0][1],1);
    const active=Number(counts?.[1][1]);
    assert.ok(active<=3);
    await redis.sadd('occupancy',active);
    // CPU-bound extraction belongs outside the read process.
    const start=performance.now();
    while(performance.now()-start<15)Math.sqrt(Math.random());
    await delay(90);
    await redis.multi().decr(owner).decr('active').sadd('success',job.id+name)
      .sadd('rss',process.memoryUsage().rss).exec();
  }),{connection,concurrency:3}));
  process.on('message',async()=>{await Promise.all(workers.map(w=>w.close()));await redis.quit();process.disconnect();});
  await Promise.all(workers.map(w=>w.waitUntilReady()));
  process.send?.('ready');
}
async function benchmark(){
  const clients=queues.map(name=>new Queue(name,{connection}));
  const policy={version:1 as const,approvedAt:new Date(Date.now()-10000).toISOString(),existingJobs:[]};
  const review=new Queue('creator-library-sync',{connection});
  try{
    await review.addBulk(Array.from({length:513},()=>({name:'new',data:{}})));
    await preparePoolAdmission(redis,policy);
    await review.add('unreviewed',{}, {timestamp:1});
    await assert.rejects(preparePoolAdmission(redis,policy),/Unreviewed/);
  }finally{await review.close();}
  const children=queues.map(()=>fork(__filename,[socket,stash,port,finops,'worker']));
  try{
    await Promise.all(children.map(child=>new Promise<void>((resolve,reject)=>{
      child.once('message',()=>resolve());child.once('exit',()=>reject(Error('burst worker exited')));
    })));
    const start=performance.now();
    const n=24;
    for(let i=0;i<n;i++)await clients[i%2].add('cold',{owner:i<9?'burst':'owner-'+i},{attempts:1});
    const samples:Record<string,number[]>={};
    const reads=[
      ['watch',stash,port,"set role anon; select count(*) from (select id from videos order by created_at desc,id desc limit 8) feed",'8'],
      ['settings',finops,'5432',"select (token_refresh('00000000-0000-4000-8000-000000000001')).daily>=0",'t'],
      ['publicStash',stash,port,"select public_stash_read(public_id)->>'publicId'=public_id::text from public_stashes where user_id='11111111-1111-4111-8111-111111111111'",'t']
    ];
    let peakAge=0;
    do{
      assert.ok(performance.now()-start<60000,'backlog failed to drain');
      await Promise.all(reads.map(async([name,dir,p,query,expected])=>{
        const t=performance.now();
        const {stdout}=await promisify(execFile)('psql',['-XAtq','-v','ON_ERROR_STOP=1','-h',dir,'-p',p,'-U','postgres','-c',query]);
        assert.equal(stdout.trim(),expected);
        (samples[name]??=[]).push(performance.now()-t);
      }));
      for(const name of queues)peakAge=Math.max(peakAge,(await queuePressure(redis,name)).headAgeMs);
      await delay(75);
    }while(await redis.scard('success')<n);
    assert.ok(await redis.sismember('occupancy','2'));
    assert.equal(await redis.get('active'),'0');
    for(const client of clients){
      assert.equal(await client.getFailedCount(),0);
      const completed=await client.getCompleted();
      assert.equal(completed.length,n/2);
      assert.ok(completed.every(j=>j.attemptsMade===1));
    }
    const p95=Object.fromEntries(Object.entries(samples).map(([k,v])=>[k,Math.ceil(v.sort((a,b)=>a-b)[Math.ceil(v.length*.95)-1])]));
    console.log(JSON.stringify({region:'local',jobs:n,drainMs:Math.ceil(performance.now()-start),peakHeadAgeMs:peakAge,
      maxWorkerRssMiB:Math.ceil(Math.max(...(await redis.smembers('rss')).map(Number))/2**20),
      readsPerSurface:samples.watch.length,readP95Ms:p95,externalCost:0}));
  }finally{
    for(const child of children)if(child.connected)child.send('stop');
    await Promise.all(clients.map(q=>q.close()));
    await redis.quit();
  }
}
(mode==='worker'?consume():benchmark()).catch(e=>{console.error(e);process.exit(1);});
