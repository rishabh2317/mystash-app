import type {Express} from 'express';
import type {SupabaseClient} from '@supabase/supabase-js';
import {supabaseUserImportAuthenticator} from '../user-import/routes';
import {findId} from '../user-import/find/queryService';
export function registerProductImageRoute(app:Express,db:SupabaseClient){
 const authenticate=supabaseUserImportAuthenticator();
 const image=async(req:import('express').Request,res:import('express').Response)=>{
  res.setHeader('Cache-Control','private, no-store');
  try{const user=await authenticate(req);if(!user){res.status(401).json({error:'authentication_required'});return;}
   const saved=!req.params.findId;
   const args=saved?{p_user:user.userId,p_product:findId(req.params.productId)}:{p_user:user.userId,p_import:findId(req.params.findId),p_product:findId(req.params.productId)};
   const lookup=()=>db.rpc(saved?'private_product_finding_image':'find_product_image',args).abortSignal(AbortSignal.timeout(10000));
   const result=await lookup();if(result.error||!result.data){res.status(404).end();return;}
   const ref=result.data as {bucket:string;path:string;revision:number};
   const bytes=await db.storage.from(ref.bucket).download(ref.path);
   const current=await lookup();
   if(bytes.error||!bytes.data||bytes.data.size>5*1024*1024||current.error||current.data?.path!==ref.path||current.data?.revision!==ref.revision){res.status(404).end();return;}
   res.setHeader('Content-Security-Policy',"default-src 'none'; sandbox");res.setHeader('Content-Type','image/jpeg');res.setHeader('X-Content-Type-Options','nosniff');res.send(Buffer.from(await bytes.data.arrayBuffer()));
  }catch{res.status(404).end();}
 };
 app.get('/finds/:findId/products/:productId/image',image);
 app.get('/finds/private-products/:productId/image',image);
}
