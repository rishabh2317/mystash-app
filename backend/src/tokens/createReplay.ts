import {createHash,randomUUID} from 'node:crypto';
import type {RequestHandler} from 'express';
import {requireAuthUser} from '../auth/requireAuth';
import {createSupabaseAdmin} from '../supabase';

function ordered(value:unknown):unknown{
  if(Array.isArray(value))return value.map(ordered);
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>[k,ordered(v)]));
  return value;
}
export function actionHash(path:string,body:unknown){
  return createHash('sha256').update(JSON.stringify([path,ordered(body??{})])).digest('hex');
}
export const protectCreateReplay:RequestHandler=async(req,res,next)=>{
  if(req.method!=='POST'||!/^\/(ingest(?:\/manual|\/[^/]+\/(products|resolve-unresolved))|publish|collections(?:\/[^/]+\/publish)?)\/?$/.test(req.path))return next();
  try{
    const user=await requireAuthUser(req,res);
    if(!user)return;
    const key=req.get('Idempotency-Key');
    if(key!==undefined&&!/^[a-zA-Z0-9_-]{1,128}$/.test(key)){res.status(400).json({error:'invalid_idempotency_key'});return;}
    const hash=actionHash(req.originalUrl,req.body),requestKey=key?'key:'+key:'legacy:'+hash,attempt=randomUUID(),db=createSupabaseAdmin();
    const {data,error}=await db.rpc('create_action_claim',{p_user:user.id,p_key:requestKey,p_hash:hash,p_attempt:attempt,p_legacy:!key});
    if(error)throw error;
    if(data.state==='replay'){res.status(data.status).json(data.body);return;}
    if(data.state!=='new'){res.status(409).json({error:data.state==='pending'?'create_already_processing':'idempotency_conflict'});return;}
    const send=res.json.bind(res);
    res.json=(body:unknown)=>{
      const status=res.statusCode;
      void (async()=>{
        const saved=await db.from('create_action_receipts').update({status,response:body}).eq('user_id',user.id)
          .eq('request_key',requestKey).eq('attempt',attempt).is('status',null).select('attempt').single();
        if(saved.error)throw saved.error;
        if(!res.destroyed)send(body);
      })().catch(()=>{if(!res.headersSent&&!res.destroyed){res.status(503);send({error:'create_receipt_unavailable'});}});
      return res;
    };
    next();
  }catch{res.status(503).json({error:'create_admission_unavailable'});}
};
