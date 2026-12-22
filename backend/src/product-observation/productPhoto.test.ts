import {test} from 'node:test';
import assert from 'node:assert/strict';
import {productPhotoUrl,originalPhotoUrl} from './productPhoto';
import {modelPhotos, type PhotoRequest} from './modelPhoto';
import type {SupabaseClient} from '@supabase/supabase-js';

const asset = 'https://images.example.com/transform/12345678-1234-1234-1234-123456789abc/front';
const invalid = asset+'?quality=90&io=width:816';
test('repairs the unsupported transform without changing the asset, quality or credentialed URLs',()=>{
  assert.equal(productPhotoUrl(invalid),asset+'?quality=90');
  assert.equal(productPhotoUrl(productPhotoUrl(invalid)),asset+'?quality=90');
  assert.equal(originalPhotoUrl(asset+'?width=128&height=96'),asset);
  for(const url of [invalid+'&token=abc',invalid+'&asset=other',invalid+'#fragment',invalid+'&X-Amz-Signature=a',invalid.replace('https:','http:'),asset+'?io=crop:1','bogus']){
    assert.equal(productPhotoUrl(url),url);
    assert.equal(originalPhotoUrl(url),null);
  }
});
const possible: PhotoRequest={id:'one',title:'Acme Orbit 2',imageUrl:null,discoverySeed:{brand:'Acme',model:'Orbit 2'}};
const row={name:'Acme Orbit Portable Speaker (2nd Gen)',brand:'Acme',model:'Orbit 2',image_url:invalid,hero:{source:'merchant',value:invalid}};
function mock(rows: unknown[]) {
  const filters:unknown[]=[];
  const query={from:()=>query,select:()=>query,eq:(...args:unknown[])=>{filters.push(args);return query;},
    in:()=>query,not:()=>query,order:()=>query,limit:()=>query,abortSignal:async()=>({data:rows})};
  return {db:query as unknown as SupabaseClient,filters};
}
test('one verified batch covers Find and private snapshots without changing matches or offers',async()=>{
  const {db,filters}=mock([row]);
  const requests=[possible,{...possible,id:'saved',discoverySeed:undefined,brand:'Acme'}, {...possible,id:'other',identityKey:'d:123'}];
  const before=JSON.stringify(requests);
  const photos=await modelPhotos(db,requests);
  assert.deepEqual([...photos],[['one',asset+'?quality=90'],['saved',asset+'?quality=90']]);
  assert.deepEqual(filters,[['status','ACTIVE'],['verification_status','VERIFIED']]);
  assert.equal(JSON.stringify(requests),before);
});
test('no substitutions, private media, untrusted provenance or failures leak into the reference',async()=>{
  const secret=asset+'?token=secret';
  const {db}=mock([{...row,brand:'Other'}, {...row,model:'Orbit 3'}, {...row,name:'Acme Orbit III'},
    {...row,hero:null},{...row,hero:{source:'merchant',value:asset}},
    {...row,image_url:secret,hero:{source:'merchant',value:secret}}]);
  assert.equal((await modelPhotos(db,[possible])).size,0);
  assert.equal((await modelPhotos({} as SupabaseClient,[possible])).size,0);
  const unused=mock([row]);
  await modelPhotos(unused.db,[{...possible,exact:true},{...possible,discoverySeed:undefined}]);
  assert.deepEqual(unused.filters,[]);
});
