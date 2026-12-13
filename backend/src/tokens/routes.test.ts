import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Express,Request,Response} from 'express';
import type {SupabaseClient,User} from '@supabase/supabase-js';
import {registerTokenRoutes} from './routes';

const actor='11111111-1111-4111-8111-111111111111', recipient='22222222-2222-4222-8222-222222222222';
function harness(admin:boolean) {
  type Handler=(req:Request,res:Response)=>Promise<void>;
  const handlers=new Map<string,Handler>();
  const calls:unknown[]=[];
  const app=Object.fromEntries(['post','put','get'].map(method=>[method,(path:string,h:Handler)=>handlers.set(path,h)])) as unknown as Express;
  const db={rpc(name:string,args:unknown){calls.push({name,args});return {error:null};}} as unknown as SupabaseClient;
  registerTokenRoutes(app,db,async()=>({id:actor,app_metadata:{mystash_token_admin:admin}} as unknown as User));
  return {calls,async grant(body:object){
    let status=200;
    const res={setHeader(){},sendStatus(n:number){status=n;},status(n:number){status=n;return this;},json(){}} as unknown as Response;
    await handlers.get('/admin/tokens/accounts/:id/grants')!({params:{id:recipient},body} as unknown as Request,res);
    return status;
  }};
}
test('grant uses verified administrator identity and rejects client-asserted privileges',async()=>{
  const body={actor:recipient,mystash_token_admin:true,amount:123,requestId:actor,reason:'pilot'};
  const normal=harness(false);assert.equal(await normal.grant(body),403);assert.deepEqual(normal.calls,[]);
  const admin=harness(true);assert.equal(await admin.grant({...body,amount:-1}),400);
  assert.equal(await admin.grant(body),204);
  assert.deepEqual(admin.calls,[{name:'token_topup',args:{p_actor:actor,p_user:recipient,p_request:actor,p_amount:123,p_reason:'pilot'}}]);
});

test('activity validates pagination and uses the authenticated wallet for every filter', async () => {
  let read!: (req:Request,res:Response)=>Promise<void>;
  const app = {
    get(path:string, handler:typeof read) { if (path==='/tokens/activity') read=handler; },
    put() {}, post() {},
  } as unknown as Express;
  const calls: unknown[]=[];
  const db = {rpc(name:string,args:unknown) {
    calls.push({name,args});
    return {data:[{id:'7'},{id:'6'},{id:'5'}],error:null};
  }} as unknown as SupabaseClient;
  registerTokenRoutes(app,db,async()=>({id:actor,app_metadata:{}} as User));
  let status=200, body:unknown;
  const res={setHeader(){},sendStatus(value:number){status=value;},json(value:unknown){body=value;}} as unknown as Response;
  for (const query of [{filter:'invalid'},{limit:'51'},{before:'9223372036854775808'}]) {
    await read({query} as unknown as Request,res);
    assert.equal(status,400);
  }
  assert.equal(calls.length,0);
  await read({query:{filter:'recharges',limit:'2',before:'9',user:recipient}} as unknown as Request,res);
  assert.deepEqual(calls,[{name:'token_activity_page',args:{p_user:actor,p_filter:'recharges',p_limit:3,p_before:'9'}}]);
  assert.deepEqual(body,{entries:[{id:'7'},{id:'6'}],next:'6'});
});
