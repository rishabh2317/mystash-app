import assert from 'node:assert/strict';
import {it} from 'node:test';
import type {Express,Request,Response} from 'express';
import {createClient} from '@supabase/supabase-js';
import {registerStashPageRoutes} from './stashPages';
import {createCartService} from './factory';

it('pages Findings through the authenticated route without reading the full cart or full Findings list',async()=>{
  const user='11111111-1111-4111-8111-111111111111';
  const keys=Array.from({length:25},(_,i)=>({id:`22222222-2222-4222-8222-${String(i).padStart(12,'0')}`,kind:'finding',stamp:'2026-12-10T00:00:00.000001+00:00'}));
  const calls:string[]=[];
  const db=createClient('https://fixture.invalid','fixture',{global:{fetch:async(input,init)=>{
    const name=new URL(String(input)).pathname.split('/').at(-1)!;
    calls.push(name);
    const args=JSON.parse(String(init?.body));
    assert.equal(args.p_user,user);
    if(name==='stash_product_facets') return Response.json([{origin:'finding',raw:'Rare category',total:1}]);
    if(name==='stash_product_window'){
      assert.equal(args.p_limit,25);
      if(args.p_categories) assert.deepEqual(args.p_categories,{finding:['Rare category'],catalog:[],discovered:[]});
      return Response.json(args.p_categories?[keys[24]]:keys);
    }
    assert.equal(name,'stash_finding_page_read');
    assert.ok(args.p_ids.length<=24);
    return Response.json(args.p_ids.map((id:string)=>({id,title:'Saved item',imageUrl:'https://fixture.invalid/img',marketProviders:[]})));
  }}});
  type Handler=(req:Request,res:Response)=>Promise<void>;
  const handlers=new Map<string,Handler>();
  const app={get:(path:string,handler:Handler)=>handlers.set(path,handler),post:()=>{}} as unknown as Express;
  registerStashPageRoutes(app,db,createCartService(db),async()=>user,async()=>{});
  let body:any;
  const res={json:(value:unknown)=>{body=value;},status:()=>res} as unknown as Response;
  await handlers.get('/cart/page')!({query:{}} as Request,res);
  assert.equal(body.findings.length,24);
  assert.equal(body.keys.length,24);
  assert.deepEqual(JSON.parse(body.cursor),keys[23]);
  assert.deepEqual(calls,['stash_product_window','stash_finding_page_read']);
  await handlers.get('/cart/page')!({query:{category:'Rare category'}} as unknown as Request,res);
  assert.deepEqual(body.keys,[keys[24]]);
  assert.equal(body.cursor,null);
});
