import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {SupabaseClient} from '@supabase/supabase-js';
import {assertTokenRuntime} from './runtime';
import {actionHash} from './createReplay';
test('production workers require both flags and the deployed dispatch contract',async()=>{
  const db=(version:number)=>({rpc:()=>({abortSignal:async()=>({data:version})})} as unknown as SupabaseClient);
  for(const [meter,pilot] of [['false','false'],['true','false'],['false','true']]){
    await assert.rejects(assertTokenRuntime(db(2),{NODE_ENV:'production',FINOPS_METERING_ENABLED:meter,MYSTASH_TOKEN_PILOT_ENABLED:pilot}));
  }
  const env={RENDER:'true',MYSTASH_TOKEN_PILOT_ENABLED:'true',FINOPS_METERING_ENABLED:'true'};
  await assert.rejects(assertTokenRuntime(db(1),env));await assertTokenRuntime(db(2),env);
});
test('Create replay distinguishes action payloads while ignoring JSON property order',()=>{
  assert.equal(actionHash('/x',{b:1,a:2}),actionHash('/x',{a:2,b:1}));
  assert.notEqual(actionHash('/x',[1,2]),actionHash('/x',[2,1]));
  assert.notEqual(actionHash('/x',{}),actionHash('/y',{}));
});
