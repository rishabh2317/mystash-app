import {GooglePlacePhotoProvider} from '../place/photos/GooglePlacePhotoProvider';
import type {MeterStore} from '../finops/meter';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Express,Request,Response} from 'express';
import type {SupabaseClient} from '@supabase/supabase-js';
import {registerPublicStashRoutes} from './routes';
import type {requireAuthUserId} from '../auth/requireAuth';
const id='11111111-1111-4111-8111-111111111111';
type Handler=(req:Request,res:Response)=>Promise<void>;
function harness(actor:string|null=id,errorCode?:string,meter?:MeterStore){
 const handlers=new Map<string,Handler>(),calls:{name:string;args:Record<string,unknown>}[]=[];
 const db={rpc(name:string,args:Record<string,unknown>){calls.push({name,args});return {async abortSignal(){return {error:errorCode?{code:errorCode}:null,data:name==='public_photo_admit'?true:name==='public_stash_item'?{id,provider:'google',providerPlaceId:'verified-venue'}:['public_stash_read','public_stash_window'].includes(name)?{publicId:id,curator:{username:'curator',firstName:'Amélie canary',avatarUrl:'https://x.supabase.co/storage/v1/object/sign/private/avatar?token=canary'},counts:{products:1,places:0},items:[{id,title:'Mug',namespace:'catalog',image:'https://merchant.example/image.jpg',cursor_time:'2026-11-17T00:00:00Z',cursor_id:id,source_url:'private-canary',metadata:{secret:'canary'}}]}:{publicId:id,visibility:'private',version:0,products:[],places:[]}};}};}} as unknown as SupabaseClient;
 const app={get(path:string,handler:Handler){handlers.set(`GET ${path}`,handler);},put(path:string,handler:Handler){handlers.set(`PUT ${path}`,handler);},post(path:string,handler:Handler){handlers.set(`POST ${path}`,handler);}} as unknown as Express;
 const authChecks:boolean[]=[];
 const authenticate=(async(_req:Request,res:Response,options?:{requireVerifiedEmail?:boolean})=>{authChecks.push(options?.requireVerifiedEmail!==false);if(!actor)res.status(401).json({error:'Unauthorized'});return actor;}) as typeof requireAuthUserId;
 registerPublicStashRoutes(app,{db,authenticate,meter,hidden:async()=>new Set<string>()});
 return {calls,authChecks,async request(route:string,body:Record<string,unknown>={},query:Record<string,string>={},authorization?:string){
  let status=200,result:unknown;const headers:Record<string,string>={};
  const req={params:{publicId:id,membershipId:id,placeId:id},body,query,headers:{authorization},socket:{remoteAddress:'127.0.0.1'}} as unknown as Request;
  const res={setHeader(k:string,v:string){headers[k]=v;},status(n:number){status=n;return res;},json(v:unknown){result=v;return res;}} as unknown as Response;
  const handle=handlers.get(route);assert.ok(handle,route);await handle(req,res);return {status,result,headers};
 }};
}
test('public routes are disabled by default without reading the database',async t=>{
 const old=process.env.PUBLIC_STASH_ENABLED;delete process.env.PUBLIC_STASH_ENABLED;t.after(()=>{if(old===undefined)delete process.env.PUBLIC_STASH_ENABLED;else process.env.PUBLIC_STASH_ENABLED=old;});
 const h=harness();assert.equal((await h.request('GET /public-stashes/:publicId')).status,404);assert.equal(h.calls.length,0);
});
test('public list response strips cursor identities, source metadata and private avatar URLs',async t=>{
 const old=process.env.PUBLIC_STASH_ENABLED;process.env.PUBLIC_STASH_ENABLED='true';t.after(()=>{if(old===undefined)delete process.env.PUBLIC_STASH_ENABLED;else process.env.PUBLIC_STASH_ENABLED=old;});
 const h=harness();const r=await h.request('GET /public-stashes/:publicId');assert.equal(r.status,200);assert.match(r.headers['Cache-Control'],/no-store/);assert.match(JSON.stringify(r.result),/"firstName":"Amélie"/);assert.doesNotMatch(JSON.stringify(r.result),/canary|cursor_id|cursor_time|source_url|metadata/);
});
test('owner mutations derive their actor from auth and reject actor injection',async t=>{
 const old=process.env.PUBLIC_STASH_ENABLED;process.env.PUBLIC_STASH_ENABLED='true';t.after(()=>{if(old===undefined)delete process.env.PUBLIC_STASH_ENABLED;else process.env.PUBLIC_STASH_ENABLED=old;});
 const guest=harness(null);assert.equal((await guest.request('PUT /public-stashes/me/visibility',{visibility:'public',expectedVersion:0})).status,401);assert.equal(guest.calls.length,0);
 const h=harness();assert.equal((await h.request('PUT /public-stashes/me/visibility',{visibility:'public',expectedVersion:0,userId:'other'})).status,400);assert.equal(h.calls.length,0);
 await h.request('PUT /public-stashes/me/visibility',{visibility:'public',expectedVersion:0});assert.equal(h.calls[0].args.p_user,id);
});
test('owner preview requires authentication and private reads expose only unavailable',async t=>{
 const old=process.env.PUBLIC_STASH_ENABLED;process.env.PUBLIC_STASH_ENABLED='true';t.after(()=>{if(old===undefined)delete process.env.PUBLIC_STASH_ENABLED;else process.env.PUBLIC_STASH_ENABLED=old;});
 const guest=harness(null);assert.equal((await guest.request('GET /public-stashes/:publicId',{}, {preview:'1'})).status,401);assert.equal(guest.calls.length,0);
 const hidden=harness(id,'P0002');const r=await hidden.request('GET /public-stashes/:publicId');assert.equal(r.status,404);assert.deepEqual(r.result,{error:'Stash unavailable'});
});

test('expected-version conflict preserves HTTP 409 from PostgREST',async t=>{
 const old=process.env.PUBLIC_STASH_ENABLED;process.env.PUBLIC_STASH_ENABLED='true';t.after(()=>{if(old===undefined)delete process.env.PUBLIC_STASH_ENABLED;else process.env.PUBLIC_STASH_ENABLED=old;});
 const h=harness(id,'PT409');assert.equal((await h.request('PUT /public-stashes/me/visibility',{visibility:'public',expectedVersion:0})).status,409);
});

test('public photo GET is free and only an authorized detail POST enters the metered Google path', async t=>{
 const flags=['PUBLIC_STASH_ENABLED','FINOPS_METERING_ENABLED'];
 for(const flag of flags){
   const original=process.env[flag];process.env[flag]='true';
   t.after(()=>{if(original===undefined)delete process.env[flag];else process.env[flag]=original;});
 }
 const actions:string[]=[],providers:string[]=[];
 const meter:MeterStore={admit:async op=>{actions.push(op.action);},start:async()=>{},finish:async()=>{}};
 t.mock.method(GooglePlacePhotoProvider.prototype,'photo',async(place:string)=>{providers.push(place);return null;});
 const path='/public-stashes/:publicId/places/:placeId/photo';
 const client=harness(null,undefined,meter);
 assert.equal((await client.request('GET '+path)).status,200);
 assert.equal((await client.request('POST '+path+'/google',{}, {preview:'1'})).status,401);
 assert.equal((await harness(null,'P0002',meter).request('POST '+path+'/google')).status,404);
 assert.deepEqual(providers,[]);
 assert.equal((await client.request('POST '+path+'/google')).status,200);
 assert.deepEqual(actions,['public_place_photo']);assert.deepEqual(providers,['verified-venue']);
});

 test('a popular link does not pool independent reader limits',async()=>{
 const {publicStashRateAllowed}=await import('./routes');
 for(let client=0;client<8;client++){
   const req={method:'GET',ip:'test-'+client,params:{publicId:id}} as unknown as Request;
   for(let read=0;read<48;read++)assert.equal(await publicStashRateAllowed(req),true);
 }
});

test('local public read limits reset at the window boundary independently of newer clients', async t => {
  const {publicStashRateAllowed} = await import('./routes');
  const req = (ip:string) => ({method:'GET',ip} as Request);
  const start = performance.now();
  let now = start;
  t.mock.method(performance, 'now', () => now);
  assert.equal(await publicStashRateAllowed(req('boundary-old'), 1), true);
  now += 30_000;
  assert.equal(await publicStashRateAllowed(req('boundary-new'), 1), true);
  now = start + 60_000;
  assert.equal(await publicStashRateAllowed(req('boundary-old'), 1), true);
  assert.equal(await publicStashRateAllowed(req('boundary-new'), 1), false);
});

test('window validators never bypass authorization, verified preview auth is request scoped',async t=>{
 const old=process.env.PUBLIC_STASH_ENABLED;process.env.PUBLIC_STASH_ENABLED='true';
 t.after(()=>{if(old===undefined)delete process.env.PUBLIC_STASH_ENABLED;else process.env.PUBLIC_STASH_ENABLED=old;});
 const route='GET /public-stashes/:publicId';
 const query={preview:'1',window:'1'};
 const h=harness();
 const first=await h.request(route,{},query,'Bearer test');
 assert.equal(first.status,200);
 assert.deepEqual(h.authChecks,[true]);
 assert.equal(h.calls[0].args.p_preview,id);
 assert.equal(h.calls[0].name,'public_stash_window');
 assert.doesNotMatch(JSON.stringify(first.result),/canary|cursor_id|cursor_time/);
 const known=(first.result as {slices:{tag:string}[]}).slices[0].tag;
 const second=await h.request(route,{},{...query,known},'Bearer test');
 assert.deepEqual(h.authChecks,[true,true]);
 assert.equal(h.calls.length,2);
 assert.deepEqual((second.result as {slices:unknown[]}).slices,[{tag:known}]);
 assert.equal((await harness(null).request(route,{},{...query,known})).status,401);
 assert.equal((await harness(id,'P0002').request(route,{},{window:'1',known})).status,404);
 assert.equal((await h.request(route,{},{window:'1',known:'invalid'})).status,400);
});
