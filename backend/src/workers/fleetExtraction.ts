import { createHash } from 'node:crypto';
import { DelayedError, type Job } from 'bullmq';
import type Redis from 'ioredis';
import type { SupabaseClient } from '@supabase/supabase-js';
import { logger } from '../logger';
import { getBullmqCommandRedis } from './redisConnection';

// Each slot follows its BullMQ lock. A crashed processor loses the slot when
// BullMQ expires that lock. A delayed callback cannot release its successor.
const acquire = `
if redis.call('GET',KEYS[2]) ~= ARGV[1] then return -1 end
local slots = redis.call('HGETALL',KEYS[1])
local total, owned = 0, 0
for i=1,#slots,2 do
  local value=cjson.decode(slots[i+1])
  if redis.call('GET',slots[i]) ~= value[1] then
    redis.call('HDEL',KEYS[1],slots[i])
  else
    total=total+1
    if value[2]==ARGV[2] then owned=owned+1 end
  end
end
if total>=tonumber(ARGV[3]) or owned>=tonumber(ARGV[4]) then return 0 end
redis.call('HSET',KEYS[1],KEYS[2],cjson.encode({ARGV[1],ARGV[2]}))
return 1`;
const release = `
local entry=redis.call('HGET',KEYS[1],ARGV[1])
if entry and cjson.decode(entry)[1]==ARGV[2] then redis.call('HDEL',KEYS[1],ARGV[1]) end`;

export function extractionLimits(env=process.env) {
  const total=Number(env.MYSTASH_EXTRACTION_SLOTS);
  const perAccount=Number(env.MYSTASH_ACCOUNT_SLOTS);
  if(!Number.isInteger(total)||total<2||total>256||!Number.isInteger(perAccount)||perAccount<1||perAccount>=total)
    throw Error('Configure 2–256 fleet extraction slots and a smaller positive per-account limit');
  return {total,perAccount};
}

export async function runFairExtraction<T>(redis:Redis, job:Job, owner:string, work:()=>Promise<T>) {
  const {total,perAccount}=extractionLimits();
  const token=job.token;
  if(!token||!job.id)throw Error('Missing extraction job lock');
  const key=job.queueQualifiedName+':'+job.id+':lock';
  const account=createHash('sha256').update(owner).digest('hex');
  const slots='mystash:fleet:extraction';
  const result=Number(await redis.eval(acquire,2,slots,key,token,account,total,perAccount));
  if(result<0)throw Error('Extraction job lock expired');
  if(result===0){
    await job.moveToDelayed(Date.now()+1000+Math.floor(Math.random()*1000),token);
    throw new DelayedError();
  }
  try{return await work();}
  finally{
    // BullMQ will release its lock after the processor returns. A lost cleanup
    // acknowledgement must not turn completed provider work into a retry.
    try{await redis.eval(release,1,slots,key,token);}
    catch{logger.warn({queue:job.queueName},'ingestion.slot_cleanup.deferred');}
  }
}

export async function withFleetExtraction<T>(job:Job, db:SupabaseClient, table:'ingest_requests'|'user_imports',
  id:string, work:()=>Promise<T>){
  if(process.env.MYSTASH_POOL_ROLE!=='ingestion')return work();
  const {data,error}=await db.from(table).select('user_id').eq('id',id).maybeSingle();
  if(error)throw Error('Extraction owner lookup unavailable');
  return runFairExtraction(getBullmqCommandRedis(),job,data?.user_id || 'unowned',work);
}
