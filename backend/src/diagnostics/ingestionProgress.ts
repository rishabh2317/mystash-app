import type Redis from 'ioredis';
import type {Express} from 'express';
import { INGESTION_QUEUES } from '../workers/ingestionRuntime';

const intervalMs=30_000;
// Service-wide progress through other jobs must not conceal an overdue active
// job. BullMQ inserts into the active list at its head. Only aggregate ages
// leave Redis. Future delayed work and intentionally paused queues stay quiet.
const agesScript=`
local prefix=ARGV[1]
local now=tonumber(ARGV[2])
local function age(id,field)
  if not id then return 0 end
  local stamp=tonumber(redis.call('HGET',prefix..id,field))
  if not stamp then return 0 end
  return math.max(0,now-stamp)
end
local active=age(redis.call('LINDEX',KEYS[1],-1),'processedOn')
if redis.call('HEXISTS',KEYS[5],'paused')==1 then return {active,0} end
local waiting=age(redis.call('LINDEX',KEYS[2],-1),'timestamp')
local priority=age(redis.call('ZRANGE',KEYS[3],0,0)[1],'timestamp')
local due=redis.call('ZRANGE',KEYS[4],0,0,'WITHSCORES')
local late=due[2] and math.max(0,now-math.floor(tonumber(due[2])/4096)) or 0
return {active,math.max(waiting,priority,late)}
`;

export async function overdueQueues(redis:Pick<Redis,'eval'>,now:number,limitMs:number) {
  const result=await Promise.all(INGESTION_QUEUES.map(async queue=>{
    const prefix='bull:'+queue+':';
    const ages=await redis.eval(agesScript,5,...['active','wait','prioritized','delayed','meta'].map(s=>prefix+s),prefix,now);
    if (!Array.isArray(ages) || ages.length!==2 || !ages.every(n=>typeof n==='number' && Number.isFinite(n)))
      throw Error('Invalid queue sample');
    return ages.some(n=>n>=limitMs)?queue:null;
  }));
  return result.filter((queue):queue is typeof INGESTION_QUEUES[number]=>queue!==null);
}

export function progressMonitor(sample:()=>Promise<readonly string[]>,onChange:(reason:string,queues:readonly string[])=>void,
  now:()=>number=Date.now) {
  let busy=false;
  let state='starting';
  let lastSample:number|undefined;
  let lastSignal='';
  return {
    async poll() {
      if (busy) return;
      busy=true;
      try {
        let queues:readonly string[]=[];
        try { queues=await sample();state=queues.length?'overdue':'ready'; }
        catch { state='unavailable'; }
        lastSample=now();
        const signal=JSON.stringify([state,queues]);
        if (signal!==lastSignal) { lastSignal=signal;onChange(state,queues); }
      } finally { busy=false; }
    },
    ready:()=>state==='ready' && lastSample!==undefined && now()-lastSample<=intervalMs*3,
  };
}

export function registerProgressProbe(app:Express,sample:()=>Promise<readonly string[]>,onChange:(state:string,queues:readonly string[])=>void) {
  const monitor=progressMonitor(sample,onChange);
  void monitor.poll();
  const timer=setInterval(()=>void monitor.poll(),intervalMs);
  timer.unref();
  app.get('/ready/ingestion-progress',(_req,res)=>{
    const ready=monitor.ready();
    res.set('Cache-Control','no-store').status(ready?200:503).json({ready});
  });
  return {poll:monitor.poll,stop:()=>clearInterval(timer)};
}
