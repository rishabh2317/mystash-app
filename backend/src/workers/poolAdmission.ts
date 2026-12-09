import type Redis from 'ioredis';
import {DelayedError,type Job} from 'bullmq';
import {assertPendingJobsApproved, INGESTION_QUEUES,type IngestionAdmission} from './ingestionRuntime';

let admission:IngestionAdmission | undefined;

// Stream the initial review in bounded Redis commands. The execution-time check
// also covers entries that move between queues/states during the scan.
export async function preparePoolAdmission(redis:Redis,policy:IngestionAdmission){
  for(const queue of INGESTION_QUEUES){
    for(const state of ['wait','active','paused','delayed','prioritized','waiting-children']){
      const list=['wait','active','paused'].includes(state);
      const key='bull:'+queue+':'+state;
      const size=list?await redis.llen(key):await redis.zcard(key);
      for(let start=0;start<size;start+=128){
        const end=Math.min(size-1,start+127);
        const ids=list?await redis.lrange(key,start,end):await redis.zrange(key,start,end);
        if(!ids.length)continue;
        const batch=redis.pipeline();
        for(const id of ids)batch.hget('bull:'+queue+':'+id,'timestamp');
        const entries=await batch.exec();
        if(!entries)throw Error('Ingestion admission unavailable');
        const pending=entries.flatMap(([err,value],i)=>{
          if(err)throw err;
          // Completed and removed during scan. A missing timestamp on a job
          // that still exists is independently rejected at execution.
          return value===null?[]:[{queue,id:ids[i],timestamp:Number(value)}];
        });
        assertPendingJobsApproved(pending,policy);
      }
    }
  }
  admission=policy;
}

export async function checkPoolJob(job:Job){
  if(process.env.MYSTASH_POOL_ROLE!=='ingestion')return;
  if(!admission)throw Error('Missing pool admission');
  try{
    assertPendingJobsApproved([{queue:job.queueName,id:job.id??'',timestamp:job.timestamp}],admission);
  }catch{
    await job.moveToDelayed(Date.now()+60000,job.token);
    throw new DelayedError();
  }
}
