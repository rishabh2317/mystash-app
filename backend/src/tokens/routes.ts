import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import type {Express, Request, Response} from 'express';
import {requireAuthUser} from '../auth/requireAuth';
import {meteringEnabled} from '../finops/meter';
import {createSupabaseAdmin} from '../supabase';
import {uuid} from '../user-import/share/contracts';

// Actor and wallet ownership come from the verified session. Admin status is server-managed.
export function registerTokenRoutes(app:Express,db=createSupabaseAdmin(),authenticate=requireAuthUser) {
  function route(admin:boolean, fn:(req:Request,res:Response,actor:string)=>Promise<void>) {
    return async(req:Request,res:Response)=>{
      res.setHeader('Cache-Control','private, no-store');
      try {
        const user=await authenticate(req,res);
        if(!user)return;
        if(admin && user.app_metadata?.mystash_token_admin!==true){res.sendStatus(403);return;}
        await fn(req,res,user.id);
      } catch {res.status(503).json({error:'token_service_unavailable'});}
    };
  }
  app.post('/admin/tokens/policies',route(true,async(req,res,actor)=>{
    const defaults=JSON.parse(readFileSync(join(__dirname,'../../config/mystash-tokens.json'),'utf8'));
    const b={allowance:defaults.dailyAllowanceTokens,allowance_usd_micros:defaults.allowanceValueUsdMicros,
      refill_seconds:defaults.refillIntervalHours*3600,find_quote:defaults.findQuoteTokens,
      create_quote:defaults.createQuoteTokens,cache_fee:defaults.cacheOnlyTokens,...req.body};
    const fields=['allowance','allowance_usd_micros','refill_seconds','find_quote','create_quote','cache_fee'] as const;
    if(!fields.every(k=>Number.isSafeInteger(b[k]))||[b.charge_empty,b.charge_partial].some(v=>v!==undefined&&typeof v!=='boolean')){res.sendStatus(400);return;}
    const row=Object.fromEntries(fields.map(k=>[k,b[k]]));
    const r=await db.from('token_policies').insert({...row,charge_empty:b.charge_empty??true,charge_partial:b.charge_partial??true,actor}).select().single();
    if(r.error){if(r.error.code==='23514'){res.sendStatus(400);return;}throw r.error;}
    res.status(201).json(r.data);
  }));
  app.put('/admin/tokens/accounts/:id',route(true,async(req,res,actor)=>{
    const {mode,policy}=req.body??{};
    if(!uuid.test(req.params.id)||!Number.isSafeInteger(policy)||!['shadow','enforce'].includes(mode)){res.sendStatus(400);return;}
    if(!meteringEnabled()||process.env.MYSTASH_TOKEN_PILOT_ENABLED!=='true'){res.status(409).json({error:'metering_required'});return;}
    const r=await db.rpc('token_enroll',{p_user:req.params.id,p_policy:policy,p_mode:mode,p_actor:actor});
    if(r.error){res.status(409).json({error:'enrollment_conflict'});return;}res.sendStatus(204);
  }));
  app.post('/admin/tokens/accounts/:id/grants',route(true,async(req,res,actor)=>{
    const {amount,requestId,reason}=req.body??{};
    if(!uuid.test(req.params.id)||typeof requestId!=='string'||!uuid.test(requestId)||!Number.isSafeInteger(amount)||amount<1||amount>1e9||
        typeof reason!=='string'||!reason.trim()||reason.length>500){res.sendStatus(400);return;}
    const r=await db.rpc('token_topup',{p_user:req.params.id,p_amount:amount,p_request:requestId,p_actor:actor,p_reason:reason});
    if(r.error){res.status(409).json({error:'grant_conflict_or_account_not_enrolled'});return;}res.sendStatus(204);
  }));
  app.get('/tokens/balance',route(false,async(_req,res,actor)=>{
    const wallet=await db.from('token_wallets').select('mode').eq('user_id',actor).maybeSingle();
    if(wallet.error)throw wallet.error;
    if(wallet.data?.mode!=='enforce'){res.json({enabled:false});return;}
    const r=await db.rpc('token_refresh',{p_user:actor});if(r.error)throw r.error;
    res.json({enabled:true,daily:r.data.daily,topup:r.data.extra,nextRefill:r.data.next_refill,refillSeconds:(Date.parse(r.data.next_refill)-Date.parse(r.data.period_start))/1000});
  }));
  app.get('/tokens/activity',route(false,async(req,res,actor)=>{
    const {filter='all',before,limit='20'}=req.query;
    if (typeof filter!=='string' || !['all','finds','recharges'].includes(filter)
      || typeof limit!=='string' || !/^(?:[1-9]|[1-4][0-9]|50)$/.test(limit)
      || (before!==undefined && (typeof before!=='string' || !/^[1-9][0-9]{0,18}$/.test(before)
        || BigInt(before)>9223372036854775807n))) { res.sendStatus(400); return; }
    const size=Number(limit);
    const {data,error}=await db.rpc('token_activity_page',{
      p_user:actor,p_filter:filter,p_before:before??null,p_limit:size+1,
    });
    if(error) throw error;
    const entries=data.slice(0,size);
    res.json({entries,next:data.length>size?entries[size-1].id:null});
  }));
  for(const retry of [false,true]){
    const handler=route(false,async(req,res,actor)=>{
      if(!uuid.test(req.params.id)){res.sendStatus(404);return;}
      const owned=await db.from('user_imports').select('id').eq('id',req.params.id).eq('user_id',actor).is('hidden_at',null).maybeSingle();
      if(owned.error)throw owned.error;
      if(!owned.data){res.sendStatus(404);return;}
      const job=await db.from('token_jobs').select('quote,state,mode').eq('id',req.params.id).eq('user_id',actor).maybeSingle();
      if(job.error)throw job.error;
      if(job.data?.mode!=='enforce'){res.json({state:'off'});return;}
      let state=job.data.state;
      if(state==='released'){
        const op=await db.from('finops_operations').select('outcome_at').eq('id',req.params.id).single();
        if(op.error)throw op.error;
        if(!op.data.outcome_at)state='held';
      }
      if(retry&&state==='held'){
        const result=await db.rpc('token_reserve',{p_op:req.params.id,p_retry:true});
        if(result.error)throw result.error; state=result.data;
      }
      const wallet=await db.rpc('token_refresh',{p_user:actor});if(wallet.error)throw wallet.error;
      res.json({state,quote:job.data.quote,nextRefill:wallet.data.next_refill});
    });
    if(retry)app.post('/tokens/finds/:id/retry',handler);else app.get('/tokens/finds/:id',handler);
  }
}
