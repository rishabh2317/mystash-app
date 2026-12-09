import {createHash,randomUUID} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import type Redis from 'ioredis';
import type {LivePriceResult} from './types';

const acquire=`
local t=redis.call('TIME')
local now=t[1]*1000+math.floor(t[2]/1000)
if redis.call('EXISTS',KEYS[3])==1 then return 2 end
redis.call('ZREMRANGEBYSCORE',KEYS[2],'-inf',now)
if redis.call('EXISTS',KEYS[1])==1 then return 0 end
if redis.call('ZCARD',KEYS[2])>=tonumber(ARGV[2]) then return -1 end
redis.call('SET',KEYS[1],ARGV[1],'PX',ARGV[3])
redis.call('ZADD',KEYS[2],now+ARGV[3],ARGV[1])
redis.call('PEXPIRE',KEYS[2],ARGV[3])
return 1`;
const finish=`
redis.call('ZREM',KEYS[2],ARGV[1])
if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end
if ARGV[2]~='' then redis.call('SET',KEYS[3],ARGV[2],'PX',ARGV[3]) end
redis.call('DEL',KEYS[1])
return 1`;

export async function sharedRefresh(redis:Redis,identity:string,host:string,limit:number,leaseMs:number,ttl:number,
  fallback:LivePriceResult,work:()=>Promise<LivePriceResult>):Promise<LivePriceResult>{
  const key='price:'+createHash('sha256').update(identity).digest('hex');
  const hostKey='price:host:'+createHash('sha256').update(host).digest('hex');
  const keys=[key+':lease',hostKey,key+':result'],token=randomUUID();
  if(redis.status==='wait'){try{await redis.connect();}catch{return fallback;}}
  if(redis.status!=='ready')return fallback;
  let granted:number;
  try{granted=Number(await redis.eval(acquire,3,...keys,token,limit,leaseMs));}catch{return fallback;}
  if(granted===-1)return fallback;
  if(granted!==1){
    try{
      for(let n=0;n<5;n++){
        const raw=await redis.get(keys[2]);
        if(raw)return {...fallback,...JSON.parse(raw)};
        if(granted===2)break;
        await wait(50);
      }
    }catch{/* Preserve the stored regional offer if Redis is unavailable. */}
    return fallback;
  }
  let value='';
  try{
    const result=await work();
    const {price,currency,availability,fetchedAt,comparisonKey,source,status}=result;
    value=JSON.stringify({price,currency,availability,fetchedAt,comparisonKey,source,status});
    return result;
  }finally{
    try{await redis.eval(finish,3,...keys,token,value,ttl);}catch{/* Lease expires without another provider call. */}
  }
}
