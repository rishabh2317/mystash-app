/** Used only by the disposable PostgreSQL integration runner. */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Express, Request, Response as ExpressResponse} from 'express';
// Exercise the mobile transport at runtime across the backend TypeScript project boundary.
const {createFindClient}=require('../../../../src/services/findClient');
import {registerFindHandlers,type FindRouteDependencies} from '../../user-import/find/routes';
import {FindQueryService} from '../../user-import/find/queryService';
import type {FindOfferDecision} from '../../product-observation/merchantActions';

export async function verifyMerchantTap(productId:string,decision:FindOfferDecision) {
  const socket=process.env.FIND_TEST_PG_SOCKET;
  assert.ok(socket?.startsWith('/private/tmp/mystash-find-foundations-'));
  const sql=(statement:string)=>execFileSync('psql',['-X','-qAt','-v','ON_ERROR_STOP=1','-h',socket!,'-p','55443','-U','postgres'],{input:statement,encoding:'utf8'}).trim();
  const lit=(value:string)=>"'"+value.replace(/'/g,"''")+"'";
  const user='11111111-1111-4111-8111-111111111111',source='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',find='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  sql(`INSERT INTO content_source_products(id,content_source_id,external_id,name,extraction_method,processor_version,evidence) VALUES(${lit(productId)},${lit(source)},${lit(productId)},'Fixture','ai_extract','test','{"discoveryEligible":true}')`);
  const commit=(value:FindOfferDecision)=>sql(`SELECT find_commit_offers(${lit(productId)},${lit(JSON.stringify(value))}::jsonb,NULL)`);
  commit(decision);
  const detail=JSON.parse(sql(`SELECT find_detail('${user}','${find}')`));
  const advertised=detail.products.find((p:{id:string})=>p.id===productId).listingActions;
  assert.deepEqual(advertised.map((a:{id:string})=>a.id),decision.actions.map(a=>a.id));
  assert.ok(detail.products.find((p:{id:string})=>p.id===productId).privateSaved);
  const savedAction=(owner:string)=>sql(`SELECT find_saved_merchant_action(${lit(owner)},${lit(productId)},${lit(decision.country)})`);
  assert.equal(JSON.parse(savedAction(user)).url,decision.actions[0]!.url);
  const other='77777777-24b2-4822-b502-222222222222';
  assert.equal(savedAction(other),'');
  sql(`INSERT INTO auth.users(id) VALUES('${other}') ON CONFLICT DO NOTHING; INSERT INTO users(id) VALUES('${other}') ON CONFLICT DO NOTHING`);
  const lateImport=sql(`INSERT INTO user_imports(user_id,raw_input,source_url,normalized_url,dedupe_key,content_source_id)
    VALUES('${other}','fixture','https://fixture.invalid','https://fixture.invalid',${lit(productId)},'${source}') RETURNING id`);
  assert.equal(JSON.parse(savedAction(other)).url,decision.actions[0]!.url);
  sql(`DELETE FROM user_imports WHERE id=${lit(lateImport)}`);

  sql(`SELECT private_product_finding_remove('${user}',${lit(productId)})`);
  assert.equal(savedAction(user),'');
  commit(decision);
  assert.equal(savedAction(user),'', 'offer refresh must preserve removal');
  const catalog='33333333-3333-4333-8333-333333333333';
  sql(`UPDATE content_source_products SET catalog_product_id='${catalog}' WHERE id=${lit(productId)}`);
  const bound=JSON.parse(sql(`SELECT find_bound_actions('${user}','${find}','${catalog}',${lit(decision.country)})`));
  assert.deepEqual(bound.filter((a:{productId:string})=>a.productId===productId).map((a:{id:string})=>a.id),advertised.map((a:{id:string})=>a.id));
  commit({...decision,actions:[...decision.actions].reverse()});

  const db={rpc(name:string,args:Record<string,string>) {
    assert.equal(name,'find_product_shopping_action');
    return {abortSignal:async()=>({error:null,data:JSON.parse(sql(`SELECT coalesce(find_product_shopping_action(${[args.p_user,args.p_import,args.p_product,args.p_id,args.p_country].map(lit).join(',')}),'null'::jsonb)`))})};
  }} as unknown as SupabaseClient;
  let post:((req:Request,res:ExpressResponse)=>Promise<void>)|undefined;
  const app={get(){},patch(){},delete(){},post(path:string,handler:typeof post){if(path.endsWith('/listing')) post=handler;}} as unknown as Express;
  registerFindHandlers(app,{queries:new FindQueryService(db),authenticate:async(req:Request)=>({userId:req.headers.authorization!.slice(7)}),
    shoppingCountry:async(req:Request)=>String(req.query.country)} as unknown as FindRouteDependencies);
  let actor=user;
  const client=createFindClient({baseURL:()=> 'https://fixture.invalid',session:async()=>({userId:actor,accessToken:actor}),
    fetch:async(input:RequestInfo|URL,init?:RequestInit)=>{
      const url=new URL(String(input));
      const parts=url.pathname.split('/');
      let code=200,body:unknown;
      const response={status(n:number){code=n;return this;},setHeader(){},json(value:unknown){body=value;}} as unknown as ExpressResponse;
      await post!({headers:{authorization:new Headers(init?.headers).get('Authorization')},params:{findId:parts[2],resultId:parts[4]},
        query:{country:url.searchParams.get('country')},body:JSON.parse(String(init?.body))} as unknown as Request,response);
      return Response.json(body,{status:code});
    }});
  for(const [i,action] of decision.actions.entries()) {
    const target=await client.resolveListing(find,productId,advertised[i].id,decision.country);
    assert.equal(target.url,action.url);
  }
  const first=decision.actions[0]!;
  actor='22222222-2222-4222-8222-222222222222';
  await assert.rejects(client.resolveListing(find,productId,first.id,decision.country),{status:404});
  actor=user;
  await assert.rejects(client.resolveListing(find,productId,first.id,'ZZ'),{status:404});
  commit({...decision,actions:decision.actions.map(a=>({...a,expiresAt:'2000-01-01T00:00:00Z'}))});
  await assert.rejects(client.resolveListing(find,productId,first.id,decision.country),{status:404});
  sql(`SELECT find_request_market('${user}','${find}','${decision.country}'); UPDATE find_offer_decisions SET due_at=now()-interval '1 minute' WHERE product_id=${lit(productId)}`);
  const claim=JSON.parse(sql('SELECT find_claim_offer_retry()'));
  assert.equal(claim.productId,productId);
  const retry=(token:string)=>sql(`SELECT find_commit_offers(${lit(productId)},${lit(JSON.stringify(decision))}::jsonb,${lit(token)})`);
  retry('33333333-3333-4333-8333-333333333333');
  await assert.rejects(client.resolveListing(find,productId,first.id,decision.country),{status:404});
  retry(claim.lease);
  assert.equal((await client.resolveListing(find,productId,first.id,decision.country)).url,first.url);
  sql(`DELETE FROM content_source_products WHERE id=${lit(productId)}`);
  await assert.rejects(client.resolveListing(find,productId,first.id,decision.country),{status:404});
}
