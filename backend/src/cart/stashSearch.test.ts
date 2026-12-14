import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { Express, Request, Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { registerPrivateStashSearch } from './stashSearch';

it('isolates continuations, rejects tampering and discards a page changed during hydration', async t => {
  const enabled = process.env.STASH_SEARCH_ENABLED;
  const secret = process.env.STASH_SEARCH_CURSOR_SECRET;
  process.env.STASH_SEARCH_ENABLED = 'true';
  process.env.STASH_SEARCH_CURSOR_SECRET = 'test-only-key'.repeat(4);
  t.after(() => {
    for (const [key, value] of [['STASH_SEARCH_ENABLED', enabled], ['STASH_SEARCH_CURSOR_SECRET', secret]] as const) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
  let owner = 'owner-a';
  let revision = '1';
  const rows = Array.from({length:25}, (_,i) => ({
    kind:'cart', id:String(i), score:100, stamp:'2026-01-01T00:00:00.000001Z',
  }));
  let handler!: (req:Request, res:Response)=>Promise<void>;
  const app = {post: (_:string, fn:typeof handler) => { handler = fn; }} as Express;
  const db = {async rpc(name:string,args:Record<string,unknown>) {
    assert.equal(args.p_user, owner);
    if (name === 'stash_search_revision') return {data:revision};
    assert.equal(name,'stash_search_page');
    assert.deepEqual(args.p_expansion,['gifts|presents|gift ideas']);
    return {data:{revision:'1', rows:args.p_after ? [] : rows}};
  }} as unknown as SupabaseClient;
  registerPrivateStashSearch(app,db,{
    owner:async()=>owner, categories:async()=>({}),
    products:async(_req,_owner,keys)=>({keys}),
  });
  async function request(input: Record<string,unknown>) {
    let status=200;
    let body!: {cursor?:string; keys?:unknown[]; error?:string};
    const res={
      set(key:string,value:string) {assert.equal(key,'Cache-Control'); assert.match(value,/no-store/);},
      json(value:typeof body) {body=value;},
      status(code:number) {status=code; return res;},
    };
    await handler({body:{tab:'products',query:'gifts',owner:'ignored',...input}} as Request,res as unknown as Response);
    return {body,status};
  }
  const first=await request({});
  assert.equal(first.body.keys?.length,24);
  const cursor=first.body.cursor!;
  assert.ok(cursor);
  assert.equal((await request({cursor})).body.keys?.length,0);
  for (const change of [{query:'bags'}, {category:'Bags'}, {tab:'places'}, {cursor:cursor+'.extra'}]) {
    assert.equal((await request({cursor,...change})).status,400);
  }
  owner='owner-b';
  assert.equal((await request({cursor})).status,400);
  revision='2';
  const stale=await request({});
  assert.equal(stale.status,409);
  assert.equal(stale.body.keys,undefined);
});
