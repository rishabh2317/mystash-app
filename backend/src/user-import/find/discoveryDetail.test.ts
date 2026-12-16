import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {SupabaseClient} from '@supabase/supabase-js';
import {FindQueryService} from './queryService';
const id='11111111-1111-4111-8111-111111111111';
const make=()=>{
 const detail={id,products:[{id,title:'Black mini dress',identityKey:null,catalogProductId:null,discoveredProductId:null,matchKind:'possible',saved:false,removed:false,imageUrl:null,discoverySeed:{brand:'ZARA',attributes:[{attribute:'brand',value:'ZARA',origin:'source_text'}]}}],places:[],outcome:{version:1,category:'completed',result:'partial',products:'failed',places:'complete',discoveryProducts:1,foundProducts:0,foundPlaces:0,resolvedPlaces:0,unverifiedPlaces:0,savedProducts:0,savedPlaces:0,stashSync:'complete',canRetryExtraction:true,canRetrySaving:false,extractionActive:false,delayed:false,finishedAt:null}};
 const calls:unknown[]=[];
 const db={rpc(name:string,args:Record<string,unknown>){calls.push([name,args]);return{abortSignal:async()=>args.p_user==='owner'?{data:detail,error:null}:{data:null,error:{code:'P0002'}}};}} as unknown as SupabaseClient;
 return {service:new FindQueryService(db),calls,detail};
};
test('owner-authorized discovery uses the requesting country without external discovery or identity writes',async()=>{
 const f=make();const india=await f.service.detail('owner',id,'IN');const usa=await f.service.detail('owner',id,'US');
 assert.match(india.products[0].discovery!.url,/zara.com\/in\//);assert.match(usa.products[0].discovery!.url,/zara.com\/us\//);
 assert.equal(india.products[0].identityKey,null);assert.equal('discoverySeed' in india.products[0],false);
 assert.deepEqual(f.calls.map(c=>(c as unknown[])[0]),['find_detail','find_detail']);
 await assert.rejects(f.service.detail('stranger',id,'IN'),/find_not_found/);
});
test('confirmed-only pages neither resolve country nor expose fallback actions',async()=>{
 const f=make();Object.assign(f.detail.products[0],{identityKey:'d:'+id});
 const d=await f.service.detail('owner',id,async()=>{throw new Error('Unnecessary country lookup');});
 assert.equal(d.products[0].discovery,null);
});

test('Find cards show the extracted brand on generic descriptions without implying a merchant match',async()=>{
 const f=make();
 for(const [brand,title,expected] of [['Xiaomi','smart tv','Xiaomi smart tv'],['Lumio','smart tv','Lumio smart tv'],["Haldiram's","Haldiram’s Bhujia Sev","Haldiram’s Bhujia Sev"]]){
   Object.assign(f.detail.products[0],{title,discoverySeed:{brand,attributes:[]}});
   const {products:[row]}=await f.service.detail('owner',id,'IN');
   assert.equal(row.title,expected);
   assert.equal(row.identityKey,null);
   assert.equal(row.discovery?.kind,'google_search');
 }
});

test('unbound TV cards include the extracted model once', async () => {
  const f = make();
  for (const [brand, model, title, expected] of [
    ['Xiaomi', 'S Mini LED', 'smart tv', 'Xiaomi S Mini LED smart tv'],
    ['Lumio', 'Vision 7 II', 'smart tv', 'Lumio Vision 7 II smart tv'],
    ['Lumio', 'Vision 7 II', 'Lumio Vision 7 II smart tv', 'Lumio Vision 7 II smart tv'],
  ]) {
    Object.assign(f.detail.products[0], {title, discoverySeed: {brand, model, attributes: []}});
    const {products: [card]} = await f.service.detail('owner', id, 'IN');
    assert.equal(card.title, expected);
    assert.equal(card.identityKey, null);
  }
});

test('model-only camera and observed controller descriptions survive into the card and discovery query', async () => {
  const f=make();
  for (const [title,model,colour,expected] of [
    ['camera','X-T4','silver','X-T4 camera'],
    ['Game Controller',null,'white and black','White and black Game Controller'],
    ['Game Controller',null,'not a colour','Game Controller'],
  ]) {
    Object.assign(f.detail.products[0],{title,discoverySeed:{brand:null,model,attributes:[]},
      observation:{productType:title,attributes:[{attribute:'colour',origin:'observed',value:colour}]}});
    const {products:[card]}=await f.service.detail('owner',id,'IN');
    assert.equal(card.title,expected);
    assert.equal(card.discovery?.query,expected);
    assert.equal(card.identityKey,null);
  }
});
