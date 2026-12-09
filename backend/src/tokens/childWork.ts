import {randomUUID} from 'node:crypto';
import type {Queue} from 'bullmq';
import {createSupabaseAdmin} from '../supabase';

export async function openChild(op:string,queue:string,key:string) {
  if(process.env.MYSTASH_TOKEN_PILOT_ENABLED!=='true')return undefined;
  const id=randomUUID();
  const {data,error}=await createSupabaseAdmin().rpc('token_open_child',{p_id:id,p_op:op,p_queue:queue,p_key:key});
  if(error)throw Error('Child admission unavailable');
  return data?id:undefined;
}

export async function childIsOpen(id?:string) {
  if(!id)return true;
  const {data,error}=await createSupabaseAdmin().from('token_child_work').select('finished_at').eq('id',id).single();
  if(error)throw Error('Child admission unavailable');
  return !data.finished_at;
}

export async function closeChild(id:string, expectedQueue?:string) {
  let update=createSupabaseAdmin().from('token_child_work').update({finished_at:new Date().toISOString()}).eq('id',id).is('finished_at',null);
  if(expectedQueue)update=update.eq('queue_name',expectedQueue);
  const {error}=await update;
  if(error)throw Error('Child completion unavailable');
}

// Redis may accept an enqueue even if its producer timed out. Inspect its actual job
// before releasing ownership. A delayed or retrying job retains the reservation.
export async function reconcileChildren(queues:Record<string,Pick<Queue,'getJob'>>) {
  const db=createSupabaseAdmin();
  const {data,error}=await db.from('token_child_work').select('id,queue_name,queue_key,created_at').is('finished_at',null)
    .in('queue_name',Object.keys(queues)).lt('created_at',new Date(Date.now()-60000).toISOString()).order('checked_at',{nullsFirst:true}).order('created_at').limit(100);
  if(error)throw error;
  if(data.length){
    const touched=await db.from('token_child_work').update({checked_at:new Date().toISOString()}).in('id',data.map(r=>r.id));
    if(touched.error)throw touched.error;
  }
  for(const row of data){
    const queue=queues[row.queue_name];
    if(!queue)continue;
    const job=await queue.getJob(row.queue_key);
    if(job && job.data.tokenChildId===row.id){
      if(!['completed','failed'].includes(await job.getState()))continue;
    } else if(Date.parse(row.created_at)>Date.now()-3600000)continue;
    await closeChild(row.id,row.queue_name);
  }
}
